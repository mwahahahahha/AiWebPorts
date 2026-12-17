#!/usr/bin/env node
// Verifies that AiWebPorts main registers ILSpy and that the ILSpy branch serves
// the built static site. Requires network access.
// Usage: node scripts/check-deployment.mjs
const OWNER = 'mwahahahahha';
const REPO = 'AiWebPorts';
const BRANCH = 'ILSpy';
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}`;

let failures = 0;
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.error(`FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
}

async function getText(ref, file) {
  const res = await fetch(`${RAW}/${ref}/${file}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${ref}/${file}`);
  return res.text();
}

try {
  const [sw, branchesText, branchApps, dataJs, appsIndex, branchJs, mainHtml, mainIcon] = await Promise.all([
    getText('main', 'sw.js'),
    getText('main', 'branches.json'),
    getText('main', 'js/branch-apps.js'),
    getText('main', 'js/data.js'),
    getText('main', 'js/apps/index.js'),
    getText('main', 'js/apps/branch.js'),
    getText('main', 'index.html'),
    fetch(`${RAW}/main/assets/icons/app-ilspy.png?t=${Date.now()}`, { cache: 'no-store' })
  ]);

  check('main/index.html serves the Windows 11 shell', mainHtml.includes('js/main.js') && mainHtml.length > 1000);
  check('main/sw.js proxies ilspy -> ILSpy/site', /ilspy:\s*\{\s*branch:\s*['"]ILSpy['"],\s*root:\s*['"]site['"]\s*\}/.test(sw));

  const branches = JSON.parse(branchesText);
  const app = (branches.apps || []).find(a => a.id === 'ilspy');
  check('main/branches.json lists ILSpy app', !!app && app.branch === BRANCH && app.repoPath === 'site' && app.entry === 'index.html' && app.source === 'github');
  check('main/branches.json ILSpy icon metadata', !!app && app.name === 'ILSpy' && /ILSpy/.test(app.description || ''));

  check('main/js/branch-apps.js has ILSpy fallback entry', /id:\s*'ilspy'/.test(branchApps) && /branch:\s*'ILSpy'/.test(branchApps) && /repoPath:\s*'site'/.test(branchApps));
  check('main/js/data.js has ILSpy app metadata', /ilspy:\s*\{/.test(dataJs) && dataJs.includes("icon: 'assets/icons/app-ilspy.png'") && /category:\s*'GitHub Apps'/.test(dataJs));
  const githubApps = /name:\s*'GitHub Apps',\s*apps:\s*\[([^\]]*)\]/.exec(dataJs);
  check('main/js/data.js GitHub Apps category lists ilspy', !!githubApps && /'ilspy'/.test(githubApps[1]));
  check('main/js/apps/index.js mounts ilspy', /ilspy:\s*mountIlspy/.test(appsIndex) && /mountIlspy/.test(appsIndex));
  check('main/js/apps/branch.js exports mountIlspy', /export const mountIlspy\s*=\s*ctx\s*=>\s*mountBranchApp\(ctx,\s*'ilspy'\)/.test(branchJs));

  const iconBytes = new Uint8Array(await mainIcon.arrayBuffer());
  const isPng = mainIcon.ok && iconBytes.length > 8 && iconBytes[0] === 0x89 && iconBytes[1] === 0x50 && iconBytes[2] === 0x4e && iconBytes[3] === 0x47;
  check('main/assets/icons/app-ilspy.png is a PNG', isPng, `HTTP ${mainIcon.status}, ${iconBytes.length} bytes`);

  const branchFiles = [
    'site/index.html',
    'site/app.js',
    'site/app.css',
    'site/_framework/dotnet.js',
    'site/refs/net11.0.pack',
    'site/samples/HelloDecompiler.dll',
    'README.md',
    'docs/testing-results.md',
    'docs/asset-license-report.md'
  ];
  const results = await Promise.all(branchFiles.map(async file => {
    const res = await fetch(`${RAW}/${BRANCH}/${file}?t=${Date.now()}`, { cache: 'no-store', method: 'HEAD' });
    return { file, ok: res.ok, status: res.status };
  }));
  for (const r of results) {
    check(`${BRANCH}/${r.file} is available`, r.ok, `HTTP ${r.status}`);
  }
  const indexHtml = await getText(BRANCH, 'site/index.html');
  check(`${BRANCH}/site/index.html is the ILSpy app shell`, indexHtml.includes('ILSpy') && indexHtml.includes('app.js'));
  const jsNotices = await fetch(`${RAW}/${BRANCH}/site/assets/THIRD-PARTY-JS-LICENSES.txt?t=${Date.now()}`, { cache: 'no-store' });
  check(`${BRANCH}/site/assets/THIRD-PARTY-JS-LICENSES.txt is available`, jsNotices.ok, `HTTP ${jsNotices.status}`);
} catch (error) {
  failures++;
  console.error(`FAIL  deployment check error: ${error.message}`);
}

if (failures > 0) {
  console.error(`\n${failures} deployment check(s) failed`);
  process.exit(1);
}
console.log('\nAll deployment checks passed');
