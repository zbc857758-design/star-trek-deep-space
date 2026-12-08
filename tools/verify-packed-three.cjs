// electron-builder prunes dependency examples (including our runtime imports).
// Verify the actual app payload before any installer or portable ZIP is made.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
module.exports = async ({appOutDir,electronPlatformName,packager}) => {
  const resources = electronPlatformName === 'darwin'
    ? path.join(appOutDir,packager.appInfo.productFilename+'.app','Contents','Resources')
    : path.join(appOutDir,'resources');
  const image = path.join(resources,'app','node_modules','three');
  const source = path.join(__dirname,'..','node_modules','three');
  const addon = path.join('examples','jsm');
  fs.accessSync(path.join(image,'build','three.webgpu.js'));
  for (const required of ['loaders/GLTFLoader.js','tsl/display/BloomNode.js'])
    fs.accessSync(path.join(source,addon,required));
  function verify(relative) {
    for (const item of fs.readdirSync(path.join(source,relative),{withFileTypes:true})) {
      const next=path.join(relative,item.name);
      if(item.isDirectory())verify(next);
      else if(item.isFile()) {
        const packed=path.join(image,next);
        if(!fs.existsSync(packed)||hash(packed)!==hash(path.join(source,next)))
          throw Error('Packaged Three.js runtime module missing or changed: '+next);
      }
    }
  }
  verify(addon);
};
