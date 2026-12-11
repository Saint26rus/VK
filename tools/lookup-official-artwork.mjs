import { readFile } from "node:fs/promises";
const catalog = JSON.parse(await readFile("src/server/catalog-builds.json", "utf8"));
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const urlAllowed = value => {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && /^[a-z0-9.-]+\.mzstatic\.com$/.test(u.hostname) && !u.username && !u.password;
  } catch { return false; }
};
let found = 0;
async function lookup(app) {
  for (const country of ["us","ru","gb"]) {
    try {
      const url = new URL("https://itunes.apple.com/lookup");
      url.search = new URLSearchParams({bundleId: app.bundleIdentifier,country,entity:"software"});
      const response = await fetch(url,{signal:AbortSignal.timeout(7000),redirect:"error",headers:{Accept:"application/json"}});
      if (!response.ok) continue;
      const json = await response.json();
      const matches = (json.results || []).filter(r=>r.bundleId===app.bundleIdentifier && r.wrapperType==="software" && urlAllowed(r.artworkUrl100));
      if (matches.length!==1) continue;
      const item=matches[0];
      const icon=await fetch(item.artworkUrl100,{signal:AbortSignal.timeout(7000),redirect:"error"});
      if(!icon.ok)continue;
      const type=icon.headers.get("content-type")?.split(";")[0];
      if(!["image/png","image/jpeg"].includes(type))continue;
      const buf=Buffer.from(await icon.arrayBuffer());
      if(buf.length<100 || buf.length>100000)continue;
      const isPNG=buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const isJPEG=buf[0]===255&&buf[1]===216&&buf[2]===255;
      if(!isPNG&&!isJPEG)continue;
      const record={slug:app.appId,bundleId:item.bundleId,trackId:item.trackId,source:item.trackViewUrl,artworkUrl:item.artworkUrl100,ext:isPNG?"png":"jpg",base64:buf.toString("base64")};
      console.log("TAPLI_ICON "+JSON.stringify(record));
      found++;
      return;
    } catch { /* missing/blocked source, never substitute another app */ }
    await sleep(500);
  }
  console.log("TAPLI_ICON_MISSING "+app.appId);
}
for(let i=0;i<catalog.length;i+=3) {
  await Promise.all(catalog.slice(i,i+3).map(lookup));
  await sleep(2500);
}
console.log("TAPLI_ICON_TOTAL "+found+" / "+catalog.length);
