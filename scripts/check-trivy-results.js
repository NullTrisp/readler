const { Buffer } = require('node:buffer');
const { appendFileSync, readFileSync } = require('node:fs');

const blockingSeverities = new Set(['HIGH', 'CRITICAL']);

function highVulnerabilities(report) {
  return (report.Results ?? []).flatMap((result) =>
    (result.Vulnerabilities ?? [])
      .filter((finding) => blockingSeverities.has(finding.Severity))
      .map((finding) => ({
        target: result.Target,
        package: finding.PkgName,
        version: finding.InstalledVersion,
        id: finding.VulnerabilityID,
        severity: finding.Severity,
      })),
  );
}

function findingKey({ target, package: packageName, version, id, severity }) {
  return JSON.stringify([target, packageName, version, id, severity]);
}

function compareTrivyReports(baseline, candidate) {
  const baselineKeys = new Set(highVulnerabilities(baseline).map(findingKey));
  const newVulnerabilities = highVulnerabilities(candidate).filter(
    (finding) => !baselineKeys.has(findingKey(finding)),
  );
  const secrets = (candidate.Results ?? []).flatMap((result) =>
    (result.Secrets ?? []).map((finding) => ({
      target: result.Target,
      rule: finding.RuleID,
      line: finding.StartLine,
    })),
  );

  return { newVulnerabilities, secrets };
}

function formatTableCell(value) {
  const text = value?.trim().replace(/\s+/g, ' ') || '—';
  return text.replace(/[&<>\\|`*_[\]~]/g, (character) => `&#${character.charCodeAt(0)};`);
}

function summarizeVulnerabilities(report) {
  const bySeverity = new Map(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'].map((severity) => [severity, []]));
  let total = 0;

  for (const result of report.Results ?? []) {
    for (const finding of result.Vulnerabilities ?? []) {
      const severity = bySeverity.has(finding.Severity) ? finding.Severity : 'UNKNOWN';
      bySeverity.get(severity).push({ finding, target: result.Target });
      total += 1;
    }
  }

  const lines = [
    '## Trivy vulnerabilities',
    '',
    '| Severity | Findings |',
    '| --- | ---: |',
    ...Array.from(bySeverity, ([severity, findings]) => `| ${severity} | ${findings.length} |`),
    `| **Total** | **${total}** |`,
    '',
    'Download the full JSON report from the `trivy-vulnerabilities` artifact.',
  ];

  if (total) {
    lines.push(
      '',
      '### Vulnerability details',
      '',
      '| Severity | Advisory | Package | Installed | Fixed in | Issue | Target |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    );

    // Reserve room for a truncation notice within the GitHub Actions step summary limit.
    const limit = 1024 * 1024 - Buffer.byteLength(`\nShowing ${total} of ${total} findings.\n`);
    let bytes = Buffer.byteLength(lines.join('\n')) + 1;
    let shown = 0;

    details: for (const [severity, findings] of bySeverity) {
      for (const { finding, target } of findings) {
        const cells = [
          severity,
          finding.VulnerabilityID,
          finding.PkgName,
          finding.InstalledVersion,
          finding.FixedVersion,
          finding.Title,
          target,
        ];
        const row = `| ${cells.map(formatTableCell).join(' | ')} |`;
        bytes += Buffer.byteLength(row) + 1;
        if (bytes > limit) break details;
        lines.push(row);
        shown += 1;
      }
    }

    if (shown < total) lines.push('', `Showing ${shown} of ${total} findings.`);
  }

  const critical = bySeverity.get('CRITICAL').length;
  const high = bySeverity.get('HIGH').length;
  const annotation = critical || high
    ? `::error title=Trivy dependency vulnerabilities::${critical} critical, ${high} high. See the run summary and the trivy-vulnerabilities artifact.`
    : null;

  return { markdown: lines.join('\n'), annotation };
}

if (require.main === module) {
  const [baselinePath, candidatePath, summaryPath] = process.argv.slice(2);
  const candidate = JSON.parse(readFileSync(candidatePath, 'utf8'));

  if (baselinePath === '--summary') {
    const { markdown, annotation } = summarizeVulnerabilities(candidate);
    if (summaryPath) {
      appendFileSync(summaryPath, `${markdown}\n`);
      if (annotation) console.log(annotation);
    } else {
      console.log(markdown);
    }
  } else if (baselinePath === '--check-high-or-critical') {
    process.exitCode = highVulnerabilities(candidate).length ? 1 : 0;
  } else {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const findings = compareTrivyReports(baseline, candidate);

    console.log(JSON.stringify(findings, null, 2));
    process.exitCode = findings.newVulnerabilities.length || findings.secrets.length ? 1 : 0;
  }
}

module.exports = { compareTrivyReports, summarizeVulnerabilities };
