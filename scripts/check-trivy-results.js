const { readFileSync } = require('node:fs');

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

if (require.main === module) {
  const [baselinePath, candidatePath] = process.argv.slice(2);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const candidate = JSON.parse(readFileSync(candidatePath, 'utf8'));
  const findings = compareTrivyReports(baseline, candidate);

  console.log(JSON.stringify(findings, null, 2));
  process.exitCode = findings.newVulnerabilities.length || findings.secrets.length ? 1 : 0;
}

module.exports = { compareTrivyReports };
