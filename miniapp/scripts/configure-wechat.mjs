import fs from "node:fs";
const appid = process.env.WECHAT_APP_ID || process.argv[2];
if (!/^wx[a-f0-9]{16}$/.test(appid || ""))
  throw Error("请提供有效的微信小程序 AppID（无需填写 AppSecret）");
const file = new URL("../src/manifest.json", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
manifest["mp-weixin"].appid = appid;
fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
console.log("小程序 AppID 已设置");
