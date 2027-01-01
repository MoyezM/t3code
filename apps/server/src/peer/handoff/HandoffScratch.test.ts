import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as HandoffScratch from "./HandoffScratch.ts";

/** One raw entry, so a test can hold what `pack` never writes. */
function entry(name: string, type: "0" | "5" | "g" | "x", body = "") {
  const content = Buffer.from(body);
  const header = Buffer.alloc(512);
  header.write(name, 0, 100);
  header.write("0000644\0", 100);
  header.write("0000000\0", 108);
  header.write("0000000\0", 116);
  header.write(`${content.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write("00000000000\0", 136);
  header.write("        ", 148);
  header.write(type, 156);
  header.write("ustar\u000000", 257);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return Buffer.concat([header, content, Buffer.alloc((512 - (content.length % 512)) % 512)]);
}

function record(key: string, value: string) {
  const rest = ` ${key}=${value}\n`;
  let length = rest.length;
  while (length !== rest.length + String(length).length)
    length = rest.length + String(length).length;
  return `${length}${rest}`;
}

const archive = (...entries: readonly Buffer[]) =>
  Buffer.concat([entry("./", "5"), ...entries, Buffer.alloc(1024)]);

const unpack = Effect.fn(function* (tar: Uint8Array) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped();
  const destination = path.join(root, "destination");
  yield* fs.makeDirectory(destination);
  yield* fs.writeFile(path.join(root, "scratch.tar"), tar);
  yield* HandoffScratch.unpack(path.join(root, "scratch.tar"), destination);
  return yield* fs.readDirectory(destination);
});

it.live("unpacks a plain archive", () =>
  Effect.gen(function* () {
    expect(yield* unpack(archive(entry("./note", "0", "hello")))).toEqual(["note"]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.each([
  [
    "a link target set for every entry",
    () => archive(entry("./g", "g", record("linkpath", "a/b")), entry("./note", "0", "hello")),
  ],
  ["a name with a NUL byte", () => archive(entry("./note\0\nrest", "0", "hello"))],
  [
    "many very deep names",
    () =>
      archive(
        ...Array.from({ length: 200 }, (_, index) => [
          entry("./x", "x", record("path", `./${"abc/".repeat(1000)}${index}`)),
          entry("./note", "0"),
        ]).flat(),
      ),
  ],
] as const)("refuses an archive with %s", ([, tar]) =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(unpack(tar()));
    expect(error).toMatchObject({
      code: "invalid_request",
      message: "The No project folder could not be unpacked safely.",
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
