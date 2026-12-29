import { describe, expect, it } from "vite-plus/test";

import {
  cliArchiveTarCommand,
  cliReleaseAssetUrl,
  cliReleaseDownloadBaseUrl,
  cliReleaseIndexPageUrl,
  desktopDownloadPage,
  newestCliReleaseVersion,
  parseChecksums,
} from "./cliRelease.ts";

describe("cliRelease", () => {
  it("parses sha256sum output including binary-mode markers", () => {
    const checksums = parseChecksums(
      [
        `${"a".repeat(64)}  t3-1.2.3-linux-x64.tar.gz`,
        `${"B".repeat(64)} *t3-1.2.3-win32-x64.zip`,
        "not a checksum line",
        "",
      ].join("\n"),
    );
    expect(checksums.get("t3-1.2.3-linux-x64.tar.gz")).toBe("a".repeat(64));
    expect(checksums.get("t3-1.2.3-win32-x64.zip")).toBe("b".repeat(64));
    expect(checksums.size).toBe(2);
  });

  it("extracts with the System32 bsdtar on Windows and plain tar elsewhere", () => {
    expect(cliArchiveTarCommand("linux", {})).toBe("tar");
    expect(cliArchiveTarCommand("win32", { SystemRoot: "D:\\Win" })).toBe(
      "D:\\Win\\System32\\tar.exe",
    );
    expect(cliArchiveTarCommand("win32", {})).toBe("C:\\Windows\\System32\\tar.exe");
  });

  it("picks the newest non-draft release on the requested channel", () => {
    const releases = [
      { tag_name: "v1.2.4-preview.20260912.9", draft: true },
      { tag_name: "v1.2.4-preview.20260912.8" },
      { tag_name: "v1.2.4-nightly.20260912.7" },
      { tag_name: "desktop-preview" },
      { tag_name: "v1.2.3" },
      { tag_name: "v1.2.3-nightly.20260911.2" },
    ];
    expect(newestCliReleaseVersion(releases, "preview")).toBe("1.2.4-preview.20260912.8");
    expect(newestCliReleaseVersion(releases, "preview", { includeDrafts: true })).toBe(
      "1.2.4-preview.20260912.9",
    );
    expect(newestCliReleaseVersion(releases, "nightly")).toBe("1.2.4-nightly.20260912.7");
    expect(newestCliReleaseVersion(releases, "stable")).toBe("1.2.3");
    expect(newestCliReleaseVersion([{ tag_name: "v1.2.3" }], "preview")).toBeUndefined();
  });

  it("reads versions from M3 Code's desktop release tags and skips its other releases", () => {
    const releases = [
      { tag_name: "m3code-weekly-2026-12-28" },
      { tag_name: "m3code-android" },
      { tag_name: "m3code-desktop-v0.1.1023" },
    ];
    expect(newestCliReleaseVersion(releases, "stable")).toBe("0.1.1023");
    expect(newestCliReleaseVersion(releases, "nightly")).toBeUndefined();
  });

  it("skips releases whose files have no archive for the platform", () => {
    const releases = [
      { tag_name: "m3code-desktop-v0.1.1055", assets: [{ name: "t3-0.1.1055-linux-x64.tar.gz" }] },
      {
        tag_name: "m3code-desktop-v0.1.1054",
        assets: [
          { name: "t3-0.1.1054-darwin-arm64.tar.gz" },
          { name: "t3-0.1.1054-linux-x64.tar.gz" },
        ],
      },
      { tag_name: "m3code-desktop-v0.1.1052", assets: [{ name: "M3-Code-Linux-x64.AppImage" }] },
    ];
    const newest = (platformKey: "linux-x64" | "darwin-arm64" | "win32-x64") =>
      newestCliReleaseVersion(releases, "stable", { platformKey });
    expect(newest("linux-x64")).toBe("0.1.1055");
    expect(newest("darwin-arm64")).toBe("0.1.1054");
    expect(newest("win32-x64")).toBeUndefined();
  });

  it("uses M3 Code's tag on GitHub and v<version> on a mirror", () => {
    const github = "https://github.com/MoyezM/t3code/releases/download/m3code-desktop-v0.1.1055";
    expect(cliReleaseDownloadBaseUrl("0.1.1055")).toBe(github);
    expect(cliReleaseDownloadBaseUrl("0.1.1055", " ")).toBe(github);
    expect(cliReleaseAssetUrl("0.1.1055", "SHA256SUMS")).toBe(`${github}/SHA256SUMS`);
    expect(cliReleaseDownloadBaseUrl("0.1.1055", "https://mirror.example/t3/")).toBe(
      "https://mirror.example/t3/v0.1.1055",
    );
    expect(cliReleaseAssetUrl("0.1.1055", "SHA256SUMS", "https://mirror.example/t3?sig=a")).toBe(
      "https://mirror.example/t3/v0.1.1055/SHA256SUMS?sig=a",
    );
  });

  it("never sends a download or release lookup upstream", () => {
    for (const url of [
      cliReleaseAssetUrl("0.1.1023", "SHA256SUMS"),
      cliReleaseDownloadBaseUrl("0.1.1023"),
      cliReleaseIndexPageUrl(1),
      desktopDownloadPage("latest"),
      desktopDownloadPage("nightly"),
    ]) {
      expect(url).toContain("/MoyezM/t3code/releases");
    }
  });
});
