import { collections } from "./shared.js";

export const MAX_BACKUP_BYTES = 64_000_000;
const MAX_FILE_BYTES = 8_000_000;
const MAX_TOTAL_FILES = 40_000_000;
const clone = (value) => JSON.parse(JSON.stringify(value));
const object = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const check = (value, message = "备份文件不完整或格式不正确") => {
  if (!value) throw Error(message);
};

function safeTree(value, depth = 0) {
  check(depth < 24);
  if (!value || typeof value !== "object") return;
  for (const key of Object.keys(value)) {
    check(!["__proto__", "constructor", "prototype"].includes(key));
    safeTree(value[key], depth + 1);
  }
}

// Backups contain a copy of the content, never a login token or an active invite.
export function snapshotForBackup(source) {
  check(object(source) && object(source.trip?.data));
  check(
    Array.isArray(source.members) &&
      source.members.length > 0 &&
      source.members.length <= 50,
  );
  check(Array.isArray(source.records) && source.records.length <= 5000);
  safeTree(source.trip.data);
  const members = source.members.map((member) => {
    check(
      typeof member.id === "string" &&
        typeof member.name === "string" &&
        member.name.trim(),
    );
    return {
      id: member.id,
      name: member.name,
      role: member.role === "viewer" ? "viewer" : "editor",
      user_id: null,
    };
  });
  check(new Set(members.map((m) => m.id)).size === members.length);
  const self = members.find((m) => m.id === source.self?.id);
  check(self);
  self.role = "owner";
  const records = source.records.map((row) => {
    check(
      typeof row.id === "string" &&
        collections.includes(row.kind) &&
        object(row.data),
    );
    safeTree(row.data);
    check(JSON.stringify(row.data).length < 40_000, "备份中的单条记录过长");
    const file = row.data.file;
    if (file != null) {
      check(
        object(file) &&
          /^[a-f0-9-]{36}$/.test(file.id) &&
          typeof file.name === "string",
      );
      check(
        typeof file.mime === "string" && typeof file.encrypted === "boolean",
      );
      check(
        Number.isSafeInteger(file.size) &&
          file.size > 0 &&
          file.size <= MAX_FILE_BYTES,
      );
    }
    return { id: row.id, kind: row.kind, data: clone(row.data), version: 1 };
  });
  check(new Set(records.map((r) => r.id)).size === records.length);
  check(JSON.stringify(records).length < 8_000_000, "行程记录太多，请分开备份");
  return {
    local: true,
    trip: { id: source.trip.id, data: clone(source.trip.data), version: 1 },
    members,
    self: { ...self },
    records,
  };
}

export function attachmentList(state) {
  const files = new Map();
  for (const row of state.records) {
    if (row.data.file) {
      const file = row.data.file,
        previous = files.get(file.id);
      check(
        !previous ||
          (previous.size === file.size &&
            previous.encrypted === file.encrypted),
        "附件信息不一致",
      );
      files.set(file.id, file);
    }
  }
  return [...files.values()];
}

export async function createBackup(
  source,
  { readFile, encodeBase64, onProgress = () => {} },
) {
  const state = snapshotForBackup(source),
    files = [],
    references = attachmentList(state);
  let size = 0;
  for (const info of references) {
    onProgress(files.length, references.length);
    const bytes = new Uint8Array(await readFile(info, state.trip.id));
    check(
      bytes.byteLength === info.size,
      "附件“" + info.name + "”不完整，请重新打开原文件后备份",
    );
    size += bytes.byteLength;
    check(size <= MAX_TOTAL_FILES, "附件总量超过 40MB，请分开保存附件后再导出");
    files.push({ id: info.id, base64: encodeBase64(bytes) });
  }
  const result = JSON.stringify({
    format: "tripmate-v4",
    exportedAt: new Date().toISOString(),
    state,
    files,
  });
  check(result.length <= MAX_BACKUP_BYTES, "备份超过 64MB，请分开保存");
  onProgress(files.length, references.length);
  return result;
}

export function parseBackup(text) {
  check(
    typeof text === "string" && text.length <= MAX_BACKUP_BYTES,
    "备份文件超过 64MB",
  );
  try {
    return JSON.parse(text);
  } catch {
    throw Error("无法读取此文件，请选择 Tripmate 的 JSON 备份");
  }
}

// Validate every attachment before the caller writes files or changes the current trip.
export async function prepareRestore(bundle, { newId, decodeBase64 }) {
  check(
    object(bundle) && ["tripmate-v3", "tripmate-v4"].includes(bundle.format),
  );
  const state = snapshotForBackup(bundle.state),
    refs = attachmentList(state);
  const complete = bundle.format === "tripmate-v4";
  check(
    !complete ||
      (Array.isArray(bundle.files) && bundle.files.length === refs.length),
  );
  const stored = new Map();
  if (complete) {
    for (const entry of bundle.files) {
      check(
        object(entry) && typeof entry.id === "string" && !stored.has(entry.id),
      );
      check(
        typeof entry.base64 === "string" && entry.base64.length <= 10_666_668,
      );
      const raw = entry.base64;
      check(
        raw.length > 0 && raw.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(raw),
      );
      const padding = raw.indexOf("=");
      check(
        padding < 0 ||
          (padding >= raw.length - 2 && /^={1,2}$/.test(raw.slice(padding))),
      );
      stored.set(entry.id, entry);
    }
  }
  const files = [],
    mapping = new Map();
  let total = 0;
  for (const info of refs) {
    let bytes;
    if (complete) {
      check(stored.has(info.id), "备份缺少附件“" + info.name + "”");
      bytes = new Uint8Array(decodeBase64(stored.get(info.id).base64));
      check(
        bytes.byteLength === info.size,
        "备份中的附件“" + info.name + "”已损坏",
      );
      total += bytes.byteLength;
      check(total <= MAX_TOTAL_FILES, "附件总量超过 40MB");
    }
    const id = await newId();
    mapping.set(info.id, id);
    if (bytes) files.push({ id, bytes });
  }
  for (const row of state.records) {
    if (row.data.file)
      row.data.file = {
        ...row.data.file,
        id: mapping.get(row.data.file.id),
        local: true,
        missing: !complete,
      };
  }
  state.trip.id = await newId();
  return {
    state,
    files,
    warning:
      !complete && refs.length
        ? "此旧版备份仅包含记录，未包含照片和票据原文件；请从原设备重新添加附件。"
        : "",
  };
}

export function remapMemberReferences(data, mapping) {
  const result = clone(data);
  if (result.per)
    result.per = Object.fromEntries(
      Object.entries(result.per)
        .filter(([key]) => mapping[key])
        .map(([key, value]) => [mapping[key], value]),
    );
  if (result.votes)
    result.votes = Object.fromEntries(
      Object.entries(result.votes)
        .filter(([id]) => mapping[id])
        .map(([id, value]) => [mapping[id], value]),
    );
  if (result.assignee) result.assignee = mapping[result.assignee] || "";
  if (result.payBy) result.payBy = mapping[result.payBy];
  if (result.participants)
    result.participants = result.participants
      .map((id) => mapping[id])
      .filter(Boolean);
  if (result.memberId) result.memberId = mapping[result.memberId] || "";
  return result;
}
