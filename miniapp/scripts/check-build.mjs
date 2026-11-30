import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../dist/build/mp-weixin");
const app = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
for (const page of app.pages) {
  for (const ext of ["js", "json", "wxml"]) {
    if (!fs.existsSync(path.join(root, page + "." + ext)))
      throw Error("缺少构建文件 " + page + "." + ext);
  }
}
const project = JSON.parse(
  fs.readFileSync(path.join(root, "project.config.json"), "utf8"),
);
if (project.compileType !== "miniprogram") throw Error("构建类型不正确");
console.log(
  "微信小程序构建检查通过，共 " +
    app.pages.length +
    " 个页面，身份配置 " +
    (project.appid === "touristappid" ? "游客模式" : project.appid),
);
