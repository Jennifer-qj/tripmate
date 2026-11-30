import { gcm } from "@noble/ciphers/aes";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha256";
import { request, model, randomBytes } from "./api.js";

const encode = (text) =>
  Uint8Array.from(unescape(encodeURIComponent(text)), (c) => c.charCodeAt(0));
const decode = (bytes) =>
  decodeURIComponent(
    escape(Array.from(bytes, (b) => String.fromCharCode(b)).join("")),
  );
const to64 = (bytes) =>
  uni.arrayBufferToBase64(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
const from64 = (value) => new Uint8Array(uni.base64ToArrayBuffer(value));
const derive = (password, salt) =>
  pbkdf2Async(sha256, encode(password), salt, {
    c: 210000,
    dkLen: 32,
    asyncTick: 20,
  });
export async function chooseFile(photo = false) {
  // #ifdef MP-WEIXIN
  if (!photo)
    return new Promise((resolve, reject) =>
      wx.chooseMessageFile({
        count: 1,
        type: "file",
        success: (r) =>
          resolve({ ...r.tempFiles[0], mime: "application/octet-stream" }),
        fail: reject,
      }),
    );
  // #endif
  // #ifdef H5
  if (!photo)
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*,application/pdf";
      input.onchange = () => {
        const file = input.files[0];
        if (file)
          resolve({ name: file.name, size: file.size, mime: file.type, file });
      };
      input.click();
    });
  // #endif
  const result = await uni.chooseImage({ count: 1, sizeType: ["compressed"] });
  return {
    path: result.tempFilePaths[0],
    name: "旅行照片.jpg",
    mime: "image/jpeg",
    size: result.tempFiles[0].size,
  };
}
async function readChosen(file) {
  // #ifdef MP-WEIXIN
  return new Promise((resolve, reject) =>
    wx
      .getFileSystemManager()
      .readFile({
        filePath: file.path,
        success: (r) => resolve(new Uint8Array(r.data)),
        fail: reject,
      }),
  );
  // #endif
  // #ifdef H5
  if (file.file) return new Uint8Array(await file.file.arrayBuffer());
  return new Uint8Array(await (await fetch(file.path)).arrayBuffer());
  // #endif
}
async function cache(id, bytes) {
  // #ifdef MP-WEIXIN
  const filePath = wx.env.USER_DATA_PATH + "/tm-" + id + ".bin";
  if (bytes) {
    await new Promise((resolve, reject) =>
      wx
        .getFileSystemManager()
        .writeFile({
          filePath,
          data: bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ),
          success: resolve,
          fail: reject,
        }),
    );
    return;
  }
  return new Promise((resolve) =>
    wx
      .getFileSystemManager()
      .readFile({
        filePath,
        success: (r) => resolve(new Uint8Array(r.data)),
        fail: () => resolve(null),
      }),
  );
  // #endif
  // #ifdef H5
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open("tripmate-mini-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction("files", bytes ? "readwrite" : "readonly");
    const r = bytes
      ? tx.objectStore("files").put(bytes, id)
      : tx.objectStore("files").get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }).finally(() => db.close());
  // #endif
}
export async function upload(file, password) {
  let bytes = await readChosen(file);
  if (bytes.length > 7500000) throw Error("附件需小于 7.5MB");
  if (password) {
    const salt = await randomBytes(16),
      iv = await randomBytes(12);
    const cipher = gcm(await derive(password, salt), iv).encrypt(bytes);
    bytes = encode(
      JSON.stringify({ salt: to64(salt), iv: to64(iv), cipher: to64(cipher) }),
    );
  }
  if (bytes.length > 8000000) throw Error("加密后的附件超过 8MB，请缩小文件");
  const info = await request(
    "/trips/" + model.state.trip.id + "/files",
    "POST",
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    {
      headers: {
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(
          password ? "encrypted.bin" : file.name,
        ),
      },
    },
  );
  await cache(info.id, bytes);
  return {
    ...info,
    name: file.name,
    mime: file.mime || "application/octet-stream",
    encrypted: Boolean(password),
  };
}
export async function getFile(info, password) {
  let bytes = await cache(info.id);
  if (!bytes) {
    bytes = new Uint8Array(
      await request(
        "/trips/" + model.state.trip.id + "/files/" + info.id,
        "GET",
        null,
        { binary: true },
      ),
    );
    await cache(info.id, bytes);
  }
  if (info.encrypted) {
    try {
      const envelope = JSON.parse(decode(bytes));
      bytes = gcm(
        await derive(password, from64(envelope.salt)),
        from64(envelope.iv),
      ).decrypt(from64(envelope.cipher));
    } catch {
      throw Error("密码不正确，无法解密");
    }
  }
  return bytes;
}
export async function saveDocument(
  bytes,
  name,
  mime = "application/octet-stream",
) {
  // #ifdef MP-WEIXIN
  const filename = name.replace(/[^\w\u4e00-\u9fff.-]/g, "_");
  const filePath = wx.env.USER_DATA_PATH + "/" + Date.now() + "-" + filename;
  await new Promise((resolve, reject) =>
    wx
      .getFileSystemManager()
      .writeFile({
        filePath,
        data: bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
        success: resolve,
        fail: reject,
      }),
  );
  if (/\.(pdf|docx?|xlsx?|pptx?)$/i.test(filename))
    await uni.openDocument({ filePath, showMenu: true });
  else if (/\.(jpe?g|png|webp)$/i.test(filename))
    await uni.previewImage({ urls: [filePath] });
  else if (wx.canIUse("shareFileMessage"))
    await new Promise((resolve, reject) =>
      wx.shareFileMessage({
        filePath,
        fileName: filename,
        success: resolve,
        fail: reject,
      }),
    );
  else
    uni.showModal({
      title: "文件已保存在小程序内",
      content: "当前微信版本不支持转发此文件，请在网页版导出。",
      showCancel: false,
    });
  return;
  // #endif
  // #ifdef H5
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  // #endif
}
export const exportText = (text, name, mime) =>
  saveDocument(encode(text), name, mime);
export async function screenshotBase64(file) {
  const bytes = await readChosen(file);
  if (bytes.length > 1100000) throw Error("截图过大，请裁剪后再试");
  return "data:" + (file.mime || "image/jpeg") + ";base64," + to64(bytes);
}
