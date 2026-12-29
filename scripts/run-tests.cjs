const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const {spawnSync}=require('node:child_process');
const project=path.resolve(__dirname,'..');
const base=process.env.BOSS_TEST_PARENT||os.tmpdir();
const root=fs.mkdtempSync(path.join(base,'boss-favorites-test-'));
const tests=fs.readdirSync(project).filter(n=>/\.test\.(mjs|cjs)$/.test(n)).sort();
try {
  const result=spawnSync(process.execPath,['--test',...tests],{cwd:project,env:{...process.env,BOSS_TEST_ROOT:root},stdio:'inherit'});
  if(result.error)throw result.error;
  process.exitCode=result.status??1;
}finally{
  // Only remove the dedicated test directory created by mkdtemp above.
  fs.rmSync(root,{recursive:true,force:true});
}
