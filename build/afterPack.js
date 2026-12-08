// macOS 免费签名：打包时给 .app 做 ad-hoc 签名（codesign --sign -）。
// 目的：让下载者看到「无法验证开发者」（可在系统设置里点仍要打开），
// 而不是更吓人的「已损坏，移到废纸篓」。
// 必须在生成 dmg / zip 之前完成，所以挂在 afterPack 钩子上。
const { execFileSync } = require('child_process');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;

  const appPath = `${context.appOutDir}/${context.packager.appInfo.productFilename}.app`;
  execFileSync('xattr', ['-cr', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  console.log(`[afterPack] 已做 ad-hoc 签名: ${appPath}`);
};
