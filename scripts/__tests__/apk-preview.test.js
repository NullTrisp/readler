const { readFileSync } = require('node:fs');
const { runInThisContext } = require('node:vm');
const { expect, jest, test } = require('@jest/globals');
const { load } = require('js-yaml');

const workflow = require.resolve('../../.github/workflows/apk-preview.yml');
const { jobs } = load(readFileSync(workflow, 'utf8'));
const buildWorkflow = load(readFileSync(require.resolve('../../.github/workflows/build-android-apk.yml'), 'utf8'));
const runPrepare = runInThisContext(`(async (github, context, core) => {
${jobs.prepare.steps[0].with.script}
})`);
const runPublish = runInThisContext(`(async (github, context, process) => {
${jobs.publish.steps[0].with.script}
})`);

test('preview builds locally while the release workflow keeps the cloud build default', () => {
  expect(buildWorkflow.on.workflow_call.inputs['local-build'].default).toBe(false);
  expect(jobs.build.with['local-build']).toBe(true);
  const buildCommand = buildWorkflow.jobs.build.steps.find(({ name }) => name === 'Build APK locally with EAS Build').run;
  expect(buildCommand).toContain('--local');
  expect(buildCommand).toContain('--output readler.apk');
  expect(buildWorkflow.jobs.build.steps.find(({ name }) => name === 'Set up Android SDK for local build').uses)
    .toContain('be39fa834029ff78f1a44aa3bb0819b8fc2bd8fd');
  expect(buildWorkflow.jobs.build.steps.find(({ name }) => name === 'Build APK on EAS').if).toBe('${{ !inputs.local-build }}');
});

const repo = { owner: 'NullTrisp', repo: 'readler' };
const artifactName = 'readler-preview-pr-42';
const artifactUrl = 'https://github.com/NullTrisp/readler/actions/runs/10/artifacts/20';
const previewProcess = { env: { ARTIFACT_ID: '20', ARTIFACT_URL: artifactUrl } };
const botComment = {
  id: 1,
  user: { login: 'github-actions[bot]' },
  body: '<!-- readler-apk-preview -->\nOld link',
};
const userComment = { ...botComment, id: 2, user: { login: 'contributor' } };

function mockRun({ action = 'labeled', labeled = action === 'labeled', artifacts = [], comments = [] } = {}) {
  const context = {
    issue: { number: 42 },
    repo,
    payload: { action, pull_request: { head: { sha: '1234567890abcdef' } } },
  };
  const github = {
    paginate: jest.fn((list) => list()),
    rest: {
      actions: {
        listArtifactsForRepo: jest.fn().mockResolvedValue(artifacts),
        deleteArtifact: jest.fn().mockResolvedValue({}),
        getArtifact: jest.fn().mockResolvedValue({ data: { expired: false } }),
      },
      issues: {
        listComments: jest.fn().mockResolvedValue(comments),
        deleteComment: jest.fn().mockResolvedValue({}),
        createComment: jest.fn().mockResolvedValue({}),
        updateComment: jest.fn().mockResolvedValue({}),
      },
      pulls: {
        get: jest.fn().mockResolvedValue({
          data: { state: 'open', labels: labeled ? [{ name: 'apk-preview' }] : [] },
        }),
      },
    },
  };
  const core = { setOutput: jest.fn() };
  return { github, context, core };
}

test('removing the label deletes artifacts and the bot comment for this PR', async () => {
  const { github, context, core } = mockRun({
    action: 'unlabeled',
    artifacts: [
      { id: 20, name: artifactName },
      { id: 21, name: artifactName },
      { id: 22, name: 'readler-preview-pr-420' },
      { id: 23, name: 'readler-apk' },
    ],
    comments: [botComment, userComment],
  });
  const { actions, issues } = github.rest;
  actions.deleteArtifact.mockRejectedValueOnce({ status: 404 });

  await runPrepare(github, context, core);

  expect(github.paginate).toHaveBeenCalledWith(actions.listArtifactsForRepo, {
    ...repo, name: artifactName, per_page: 100,
  });
  expect(actions.deleteArtifact.mock.calls).toEqual([
    [{ ...repo, artifact_id: 20 }],
    [{ ...repo, artifact_id: 21 }],
  ]);
  expect(issues.deleteComment.mock.calls).toEqual([[{ ...repo, comment_id: botComment.id }]]);
  expect(core.setOutput).not.toHaveBeenCalled();
});

test('reapplying the label clears the previous artifact before requesting a build', async () => {
  const { github, context, core } = mockRun({ artifacts: [{ id: 20, name: artifactName }] });

  await runPrepare(github, context, core);

  expect(github.rest.actions.deleteArtifact).toHaveBeenCalledWith({ ...repo, artifact_id: 20 });
  expect(core.setOutput).toHaveBeenCalledWith('artifact-name', artifactName);
});

test.each([
  ['labeled', false],
  ['unlabeled', true],
])('ignores a stale %s event', async (action, labeled) => {
  const { github, context, core } = mockRun({ action, labeled });

  await runPrepare(github, context, core);

  expect(github.paginate).not.toHaveBeenCalled();
  expect(core.setOutput).not.toHaveBeenCalled();
});

test('posts the artifact link and the built commit to the PR', async () => {
  const { github, context } = mockRun({ comments: [userComment] });

  await runPublish(github, context, previewProcess);

  const { issues } = github.rest;
  expect(issues.updateComment).not.toHaveBeenCalled();
  expect(issues.createComment).toHaveBeenCalledWith({
    ...repo, issue_number: 42, body: expect.stringContaining(`[Download the APK artifact](${artifactUrl})`),
  });
  expect(issues.createComment.mock.calls[0][0].body).toContain('1234567');
});

test('updates the bot comment on a publish retry', async () => {
  const { github, context } = mockRun({ comments: [botComment] });

  await runPublish(github, context, previewProcess);

  expect(github.rest.issues.updateComment).toHaveBeenCalledWith({
    ...repo, comment_id: botComment.id, body: expect.stringContaining(artifactUrl),
  });
  expect(github.rest.issues.createComment).not.toHaveBeenCalled();
});

test('deletes a late upload if the label was removed during the build', async () => {
  const { github, context } = mockRun({ labeled: false });

  await runPublish(github, context, previewProcess);

  expect(github.rest.actions.deleteArtifact).toHaveBeenCalledWith({ ...repo, artifact_id: 20 });
  expect(github.paginate).not.toHaveBeenCalled();
  expect(github.rest.issues.createComment).not.toHaveBeenCalled();
});

test('does not repost an artifact deleted before a publish retry', async () => {
  const { github, context } = mockRun();
  github.rest.actions.getArtifact.mockRejectedValueOnce({ status: 404 });

  await runPublish(github, context, previewProcess);

  expect(github.rest.issues.createComment).not.toHaveBeenCalled();
});
