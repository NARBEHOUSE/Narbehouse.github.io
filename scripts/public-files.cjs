'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const extensions=new Set(['.html','.js','.mjs','.css','.json','.webmanifest','.svg','.png','.jpg','.jpeg','.gif','.webp','.ico','.wav','.mp3','.mp4','.webm','.ogg','.wasm','.gz','.csv','.txt','.woff','.woff2','.ttf','.glb','.gltf','.bin','.obj','.mtl']);
// Share the exact Book Us paths between the build and local preview.
const bookUsFiles=new Set([
    'book-us.html','book-us.js','styles/book-us.css','styles/dream.css','data/book-us.js'
]);
// One publication rule for the website build and the local preview. (Benny's Hub and the games have their own
// rules in their own repos.)
async function isPublicFile(root,source){
    const rel=path.relative(root,source).replaceAll('\\','/');const name=path.basename(source);
    const stat=await fs.lstat(source);
    if(stat.isSymbolicLink())throw Error('Symlink in public files');
    // Check parent directories too, since these files are copied individually.
    if(bookUsFiles.has(rel)&&(!stat.isFile()||await fs.realpath(source)!==source))throw Error('Unsafe public file: '+rel);
    if(name.startsWith('.')||/(?:^|\/)(node_modules|__pycache__|chrome_profile|tests|artifacts|playwright-report|test-results)(?:\/|$)/.test(rel)||/^package(?:-lock)?\.json$|^playwright\.config\./.test(name))return false;
    // Keep original project photographs as source; publish the compressed JPEG derivatives.
    if(/^codex-physical-builds\/images\/.*\.png$/i.test(rel))return false;
    // Private publishing records never enter a website build, regardless of file type.
    if (/(?:^|\/)rights and publishing[^/]*(?:\/|$)/i.test(rel)) return false;
    return (await fs.stat(source)).isDirectory()||/(?:^|[-_.])(?:LICENSE|COPYING|NOTICE|CREDITS)(?:\.(?:md|txt))?$/i.test(name)||extensions.has(path.extname(name).toLowerCase());
}
module.exports={isPublicFile,bookUsFiles};
