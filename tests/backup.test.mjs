import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createBackup,
  prepareRestore,
  parseBackup,
  remapMemberReferences,
} from "../backup.js";
const fileId = crypto.randomUUID();
const snapshot = () => ({
  trip: {
    id: "source",
    code: "secret-editor-invite",
    view_code: "secret-view-invite",
    data: { title: "顺德", budgetCents: 12300 },
  },
  self: { id: "m1", role: "viewer", user_id: "real-user" },
  members: [{ id: "m1", name: "旅行者", role: "viewer", user_id: "real-user" }],
  records: [
    {
      id: "r1",
      kind: "vault",
      version: 4,
      data: {
        title: "车票",
        file: {
          id: fileId,
          size: 4,
          name: "车票.pdf",
          mime: "application/pdf",
          encrypted: true,
        },
      },
    },
  ],
});
const codec = {
  encodeBase64: (b) => Buffer.from(b).toString("base64"),
  decodeBase64: (b) => new Uint8Array(Buffer.from(b, "base64")),
  newId: () => crypto.randomUUID(),
};

test("complete backup preserves encrypted bytes, strips identity/invites and restores an independent local copy", async () => {
  const source = snapshot();
  const text = await createBackup(source, {
    ...codec,
    readFile: async () => new Uint8Array([0, 255, 128, 9]),
  });
  assert.ok(
    !text.includes("secret-editor-invite") && !text.includes("real-user"),
  );
  const first = await prepareRestore(parseBackup(text), codec),
    second = await prepareRestore(parseBackup(text), codec);
  assert.deepEqual([...first.files[0].bytes], [0, 255, 128, 9]);
  assert.equal(first.state.self.role, "owner");
  assert.equal(first.state.members[0].role, "owner");
  assert.equal(first.state.records[0].data.file.encrypted, true);
  assert.equal(first.state.records[0].data.file.local, true);
  assert.notEqual(first.state.trip.id, source.trip.id);
  assert.notEqual(first.files[0].id, second.files[0].id);
  assert.equal(source.self.role, "viewer");
  assert.equal(source.records[0].data.file.id, fileId);
});

test("backup captures content before asynchronous file reads and fails explicitly when attachment content is missing", async () => {
  const source = snapshot();
  let finish;
  const pending = createBackup(source, {
    ...codec,
    readFile: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  source.trip.data.title = "changed";
  finish(new Uint8Array([1, 2, 3, 4]));
  assert.equal(parseBackup(await pending).state.trip.data.title, "顺德");
  await assert.rejects(
    createBackup(source, {
      ...codec,
      readFile: async () => new Uint8Array([1]),
    }),
    /不完整/,
  );
});

test("import rejects corrupt, duplicated or mismatched attachments before writing any files", async () => {
  const value = parseBackup(
    await createBackup(snapshot(), {
      ...codec,
      readFile: async () => new Uint8Array([1, 2, 3, 4]),
    }),
  );
  for (const corrupt of [
    { ...value, files: [] },
    { ...value, files: [{ id: fileId, base64: "!bad" }] },
    { ...value, files: [{ id: fileId, base64: "YQ==" }] },
    { ...value, files: [{ id: "wrong-id", base64: "AQIDBA==" }] },
  ])
    await assert.rejects(prepareRestore(corrupt, codec));
  const unsafe = JSON.parse(
    JSON.stringify(value).replace(
      '"title":"顺德"',
      '"__proto__":{"polluted":true},"title":"顺德"',
    ),
  );
  await assert.rejects(prepareRestore(unsafe, codec));
  assert.equal({}.polluted, undefined);
});

test("legacy backups recover records with an explicit missing-attachment warning", async () => {
  const restored = await prepareRestore(
    { format: "tripmate-v3", state: snapshot() },
    codec,
  );
  assert.equal(restored.files.length, 0);
  assert.match(restored.warning, /未包含/);
  assert.equal(restored.state.records[0].data.file.missing, true);
});

test("upload remaps packing, expense and ownership references to cloud member IDs", () => {
  const data = {
    per: { a: "done", gone: "todo" },
    assignee: "a",
    payBy: "a",
    participants: ["a", "b"],
    memberId: "b",
  };
  assert.deepEqual(
    remapMemberReferences(data, { a: "cloud-a", b: "cloud-b" }),
    {
      per: { "cloud-a": "done" },
      assignee: "cloud-a",
      payBy: "cloud-a",
      participants: ["cloud-a", "cloud-b"],
      memberId: "cloud-b",
    },
  );
});
