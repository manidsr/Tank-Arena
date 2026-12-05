import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = dirname(fileURLToPath(import.meta.url));
const root = resolve(mobile, '..');
const work = join(mobile, '.build');
const assets = join(work, 'assets');
mkdirSync(assets, { recursive: true });
cpSync(join(root, 'dist/public/client.js'), join(assets, 'client.js'));
await build({
  entryPoints:[join(mobile,'native-bridge.ts')], bundle:true, minify:true, target:'es2020',
  outfile:join(assets,'native-bridge.js'),
  plugins:[{
    name:'workspace-files',
    setup(build) {
      build.onResolve({filter:/.*/}, args => {
        const path = resolve(args.importer ? dirname(args.importer) : root, args.path);
        return {path: extname(path) ? path : path + '.ts', namespace:'workspace'};
      });
      build.onLoad({filter:/.*/, namespace:'workspace'}, args => ({
        contents:readFileSync(args.path), loader:extname(args.path) === '.ts' ? 'ts' : 'dataurl',
      }));
    },
  }],
});
const html=readFileSync(join(root,'dist/public/index.html'),'utf8');
writeFileSync(join(assets,'index.html'),html.replace('<script src="/client.js">','<script src="/native-bridge.js"></script><script src="/client.js">'));
if (process.argv.includes('--assets-only')) process.exit(0);

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk) throw Error('Set ANDROID_HOME to the Android SDK directory.');
const androidJar = join(sdk,'platforms','android-35','android.jar');
const versions = readdirSync(join(sdk,'build-tools')).filter(v=>/^\d+\.\d+\.\d+$/.test(v));
const version = versions.sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0];
if (!version || !existsSync(androidJar)) throw Error('Install Android SDK Platform 35 and Android SDK Build-Tools.');
const bin=join(sdk,'build-tools',version);
const exe = process.platform==='win32'?'.exe':'';
const jdk = name=>process.env.JAVA_HOME ? join(process.env.JAVA_HOME,'bin',name+exe) : name;
function run(command,args){
  const result=spawnSync(command,args,{cwd:work,stdio:'inherit'});
  if(result.error) throw result.error;
  if(result.status!==0) throw Error(command+' exited '+result.status);
}
const native=join(mobile,'native');
const classes=join(work,'online-classes');
mkdirSync(classes,{recursive:true});
const aapt=join(bin,'aapt2'+exe);
run(aapt,['compile','--dir',join(native,'res'),'-o','resources.zip']);
run(aapt,['link','-I',androidJar,'--manifest',join(native,'AndroidManifest.xml'),'-A',assets,'-o','unsigned.apk','resources.zip']);
const source=join(native,'java/com/tankarena/game');
run(jdk('javac'),['--release','8','-classpath',androidJar,'-d',classes,...readdirSync(source).filter(n=>n.endsWith('.java')).map(n=>join(source,n))]);
run(jdk('jar'),['cf','classes.jar','-C',classes,'.']);
run(jdk('java'),['-cp',join(bin,'lib/d8.jar'),'com.android.tools.r8.D8','--min-api','26','--lib',androidJar,'--output',work,'classes.jar']);
run(jdk('jar'),['uf','unsigned.apk','classes.dex']);
run(join(bin,'zipalign'+exe),['-f','4','unsigned.apk','aligned.apk']);
const key=join(work,'debug.keystore');
if(!existsSync(key)) run(jdk('keytool'),['-genkeypair','-keystore',key,'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-validity','10000','-dname','CN=Android Debug']);
const signer=join(bin,'lib/apksigner.jar');
const apk=join(root,'dist','Tank-Arena-debug.apk');
run(jdk('java'),['-jar',signer,'sign','--ks',key,'--ks-pass','pass:android','--out',apk,'aligned.apk']);
run(jdk('java'),['-jar',signer,'verify','--verbose',apk]);
cpSync(apk,join(root,'dist','Tank-Arena.apk'));
const downloads = join(root,'website','downloads');
mkdirSync(downloads,{recursive:true});
cpSync(apk,join(downloads,'Tank-Arena.apk'));
console.log('APK: '+apk);

