const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const m=JSON.parse(fs.readFileSync('version.json'));
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
assert.equal(hash(m.entry),m.sha256);assert.equal(fs.statSync(m.entry).size,m.sizeBytes);
for(const f of [m.entry,...m.history]){
 const s=fs.readFileSync(f,'utf8');assert.match(s,/defaultLat:\s*39\.9042/);assert.match(s,/defaultLon:\s*116\.4074/);
 assert(!/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(s));
 if(s.includes('const OSM_SEARCH='))assert(s.includes('const OSM_SEARCH="";'));
}
console.log('PASS public source configuration, archive manifest, checksums and basic secret patterns');
