import { gcm } from "@noble/ciphers/aes";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha256";
import {
  request,
  model,
  randomBytes,
  newId,
  acceptLocal,
  publishLocal,
} from "./api.js";
import {
  createBackup,
  parseBackup,
  prepareRestore,
  MAX_BACKUP_BYTES,
} from "../../backup.js";

const encode = (text) =>
  Uint8Array.from(unescape(encodeURIComponent(text)), (c) => c.charCodeAt(0));
const decode = (bytes) => {
  if (typeof TextDecoder !== "undefined")
    return new TextDecoder().decode(bytes);
  const parts = [];
  for (let i = 0; i < bytes.length; i += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return decodeURIComponent(escape(parts.join("")));
};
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
export async function chooseFile(photo = false, backup = false) {
  // #ifdef MP-WEIXIN
  if (!photo)
    return new Promise((resolve, reject) =>
      wx.chooseMessageFile({
        count: 1,
        type: "file",
        ...(backup ? { extension: ["json"] } : {}),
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
      input.accept = backup
        ? ".json,application/json"
        : "image/*,application/pdf";
      input.onchange = () => {
        const file = input.files[0];
        if (file)
          resolve({ name: file.name, size: file.size, mime: file.type, file });
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  // #endif
  const result = await uni.chooseImage({ count: 1, sizeType: ["compressed"] });
  const path = result.tempFilePaths[0], picked = result.tempFiles[0];
  let mime = typeof picked.type === "string" && picked.type.startsWith("image/") ? picked.type : "";
  if (!mime) {
    try { const info = await uni.getImageInfo({src:path}); const type = info.type === "jpg" ? "jpeg" : info.type;
      if (["jpeg","png","gif","webp","avif"].includes(type)) mime = "image/" + type;
    } catch {}
  }
  mime ||= "image/jpeg";
  return {
    path,
    name: picked.name || "旅行照片." + (mime.split("/")[1] === "jpeg" ? "jpg" : mime.split("/")[1]),
    mime, size: picked.size,
  };
}
async function readChosen(file) {
  // #ifdef MP-WEIXIN
  return new Promise((resolve, reject) =>
    wx.getFileSystemManager().readFile({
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
      wx.getFileSystemManager().writeFile({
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
    wx.getFileSystemManager().readFile({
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
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error("本机存储未完成"));
  }).finally(() => db.close());
  // #endif
}
export async function upload(file, password) {
  const tripId = model.state.trip.id,
    local = Boolean(model.state.local);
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
  const info = local
    ? { id: await newId(), size: bytes.byteLength }
    : await request(
        "/trips/" + tripId + "/files",
        "POST",
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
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
  if (model.state.trip.id !== tripId)
    throw Error("行程已切换，请在原行程重新添加附件");
  return {
    ...info,
    name: file.name,
    mime: file.mime || "application/octet-stream",
    encrypted: Boolean(password),
    local,
  };
}
export async function rawFile(info, tripId = model.state.trip.id) {
  let bytes = await cache(info.id);
  if (!bytes) {
    if (info.local || info.missing)
      throw Error("本机缺少附件“" + info.name + "”，请在原设备重新添加");
    bytes = new Uint8Array(
      await request("/trips/" + tripId + "/files/" + info.id, "GET", null, {
        binary: true,
      }),
    );
    await cache(info.id, bytes);
  }
  return bytes;
}
export async function getFile(info, password) {
  let bytes = await rawFile(info);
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
export const exportCompleteBackup = () =>
  createBackup(JSON.parse(JSON.stringify(model.state)), {
    readFile: rawFile,
    encodeBase64: to64,
  });
export async function restoreFromBackup(file) {
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) throw Error("备份文件超过 64MB");
  const bytes = await readChosen(file);
  if (bytes.byteLength > MAX_BACKUP_BYTES) throw Error("备份文件超过 64MB");
  const result = await prepareRestore(parseBackup(decode(bytes)), {
    newId,
    decodeBase64: from64,
  });
  for (const entry of result.files) await cache(entry.id, entry.bytes);
  acceptLocal(result.state);
  return result.warning;
}
export const uploadLocalTrip = () =>
  publishLocal(async (info, tripId, oldTripId) => {
    const bytes = await rawFile(info, oldTripId);
    const remote = await request(
      "/trips/" + tripId + "/files",
      "POST",
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      {
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Name": encodeURIComponent(
            info.encrypted ? "encrypted.bin" : info.name,
          ),
        },
      },
    );
    await cache(remote.id, bytes);
    return {
      ...info,
      ...remote,
      name: info.name,
      mime: info.mime,
      encrypted: info.encrypted,
      local: false,
      missing: false,
    };
  });
export async function saveDocument(
  bytes,
  name,
  mime = "application/octet-stream",
) {
  // #ifdef MP-WEIXIN
  const filename = name.replace(/[^\w\u4e00-\u9fff.-]/g, "_");
  const filePath = wx.env.USER_DATA_PATH + "/" + Date.now() + "-" + filename;
  await new Promise((resolve, reject) =>
    wx.getFileSystemManager().writeFile({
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
  if (globalThis.Capacitor?.isNativePlatform?.()) {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const safeName = name.replace(/[\\/:*?"<>|]/g, "_");
    const target = "tripmate-exports/" + Date.now() + "/" + safeName;
    const result = await Filesystem.writeFile({path:target,directory:Directory.Cache,data:to64(bytes),recursive:true});
    // Android recipients can still be reading the URI after the share sheet closes.
    await Share.share({title:safeName,files:[result.uri]});
    return;
  }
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
