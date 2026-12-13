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

function summarizeVulnerabilities(report) {
  const counts = new Map(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'].map((severity) => [severity, 0]));
  let total = 0;

  for (const result of report.Results ?? []) {
    for (const finding of result.Vulnerabilities ?? []) {
      const severity = counts.has(finding.Severity) ? finding.Severity : 'UNKNOWN';
      counts.set(severity, counts.get(severity) + 1);
      total += 1;
    }
  }

  const markdown = [
    '## Trivy vulnerabilities',
    '',
    '| Severity | Findings |',
    '| --- | ---: |',
    ...Array.from(counts, ([severity, count]) => `| ${severity} | ${count} |`),
    `| **Total** | **${total}** |`,
    '',
    'Download the full JSON report from the `trivy-vulnerabilities` artifact.',
  ].join('\n');

  const critical = counts.get('CRITICAL');
  const high = counts.get('HIGH');
  const annotation = critical || high
    ? `::error title=Trivy dependency vulnerabilities::${critical} critical, ${high} high. See the run summary and the trivy-vulnerabilities artifact.`
    : null;

  return { markdown, annotation };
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
