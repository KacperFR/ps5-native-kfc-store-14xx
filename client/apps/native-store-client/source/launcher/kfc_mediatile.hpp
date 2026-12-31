// SPDX-License-Identifier: GPL-3.0-or-later
// Native PS5 Media tab WebApp tile registration (KFCS00001 — "KFC Store").
// Opens the local KFC Store Sources Manager at http://127.0.0.1:4179/ directly
// in the PS5 native browser so users can add, edit, test, and switch sources.
#pragma once

#include "kfc_mediatile_icon.h"

#include <onion/log.h>
#include <ps5/kernel.h>

#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <sys/stat.h>
#include <unistd.h>

extern "C" {
int sceKernelLoadStartModule(const char *path, size_t args, const void *argp,
                             uint32_t flags, const void *opt, int *res);
}

namespace homebrew_tab {

constexpr const char *kKfcMediaTileTitleId = "KFCS00001";
constexpr const char *kKfcMediaTileTitleName = "KFC Store";
constexpr std::uint16_t kKfcMediaTilePort = 4179u;

namespace mediatile_detail {

constexpr const char *kNidAppInstInit = "540lotO7oHE";
constexpr const char *kNidAppInstInstallTitleDir = "Wudg3Xe3heE";

inline bool write_file_bytes(const char *path, const void *buf, size_t len) {
  FILE *f = std::fopen(path, "wb");
  if (!f) return false;
  const size_t n = std::fwrite(buf, 1, len, f);
  const bool closed = std::fclose(f) == 0;
  return n == len && closed;
}

inline uint32_t load_appinst_module(pid_t me) {
  uint32_t handle = 0;
  if (kernel_dynlib_handle(me, "libSceAppInstUtil.sprx", &handle) == 0 &&
      handle != 0) {
    return handle;
  }

  int res = 0;
  (void)sceKernelLoadStartModule("/system/common/lib/libSceLibcInternal.sprx",
                                 0, nullptr, 0, nullptr, &res);
  if (sceKernelLoadStartModule("/system/common/lib/libSceIpmi.sprx", 0, nullptr,
                               0, nullptr, &res) < 0) {
    (void)sceKernelLoadStartModule("/system/priv/lib/libSceIpmi.sprx", 0,
                                   nullptr, 0, nullptr, &res);
  }

  int h = sceKernelLoadStartModule("/system/common/lib/libSceAppInstUtil.sprx",
                                   0, nullptr, 0, nullptr, &res);
  if (h < 0) {
    h = sceKernelLoadStartModule("/system/priv/lib/libSceAppInstUtil.sprx", 0,
                                 nullptr, 0, nullptr, &res);
  }
  if (h > 0) return static_cast<uint32_t>(h);

  if (kernel_dynlib_handle(me, "libSceAppInstUtil.sprx", &handle) == 0 &&
      handle != 0) {
    return handle;
  }
  return 0;
}

} // namespace mediatile_detail

inline bool register_kfc_media_tile(
    std::uint16_t web_port = kKfcMediaTilePort) {
  char base_dir[128], sys_dir[128], param_path[160], icon_path[160],
      marker_path[160], appmeta_param[160];
  std::snprintf(base_dir, sizeof(base_dir), "/user/app/%s",
                kKfcMediaTileTitleId);
  std::snprintf(sys_dir, sizeof(sys_dir), "/user/app/%s/sce_sys",
                kKfcMediaTileTitleId);
  std::snprintf(param_path, sizeof(param_path), "%s/param.json", sys_dir);
  std::snprintf(icon_path, sizeof(icon_path), "%s/icon0.png", sys_dir);
  std::snprintf(marker_path, sizeof(marker_path), "%s/.registered", sys_dir);
  std::snprintf(appmeta_param, sizeof(appmeta_param),
                "/user/appmeta/%s/param.json", kKfcMediaTileTitleId);

  char param[512];
  const int plen = std::snprintf(
      param, sizeof(param),
      "{\n"
      "  \"applicationCategoryType\": 65536,\n"
      "  \"titleId\": \"%s\",\n"
      "  \"deeplinkUri\": \"http://127.0.0.1:%u/\",\n"
      "  \"localizedParameters\": {\n"
      "    \"defaultLanguage\": \"en-US\",\n"
      "    \"en-US\": {\n"
      "      \"titleName\": \"%s\"\n"
      "    }\n"
      "  }\n"
      "}\n",
      kKfcMediaTileTitleId, static_cast<unsigned>(web_port),
      kKfcMediaTileTitleName);
  if (plen <= 0 || static_cast<size_t>(plen) >= sizeof(param)) return false;

  // Skip slow AppInstUtil re-registration when tile assets already match.
  {
    FILE *ef = std::fopen(param_path, "rb");
    if (ef) {
      char cur[512];
      const size_t rn = std::fread(cur, 1, sizeof(cur), ef);
      std::fclose(ef);
      struct stat st_ic {}, st_mk {}, st_meta {};
      if (rn == static_cast<size_t>(plen) && std::memcmp(cur, param, rn) == 0 &&
          stat(icon_path, &st_ic) == 0 &&
          static_cast<size_t>(st_ic.st_size) == sizeof(kKfcMediaTileIconPng) &&
          stat(marker_path, &st_mk) == 0 &&
          stat(appmeta_param, &st_meta) == 0) {
        LOG_INFO("Media tab tile %s already registered (port %u)",
                 kKfcMediaTileTitleId, static_cast<unsigned>(web_port));
        return true;
      }
    }
  }

  const pid_t me = getpid();
  const uint32_t handle = mediatile_detail::load_appinst_module(me);
  if (!handle) {
    LOG_WARN("Media tab tile: could not load libSceAppInstUtil.sprx");
    return false;
  }

  using InitFn = int (*)();
  using InstallDirFn = int (*)(const char *, const char *, void *);

  const auto fn_init = reinterpret_cast<InitFn>(
      kernel_dynlib_resolve(me, handle, mediatile_detail::kNidAppInstInit));
  if (!fn_init) {
    LOG_WARN("Media tab tile: sceAppInstUtilInitialize symbol unavailable");
    return false;
  }
  int rc = fn_init();
  if (rc != 0) {
    LOG_WARN("Media tab tile: sceAppInstUtilInitialize rc=0x%08x",
             static_cast<unsigned>(rc));
    return false;
  }

  (void)mkdir("/user/app", 0700);
  (void)mkdir(base_dir, 0755);
  (void)mkdir(sys_dir, 0755);

  if (!mediatile_detail::write_file_bytes(param_path, param,
                                          static_cast<size_t>(plen)) ||
      !mediatile_detail::write_file_bytes(icon_path, kKfcMediaTileIconPng,
                                          sizeof(kKfcMediaTileIconPng))) {
    LOG_WARN("Media tab tile: failed to write %s assets (errno=%d)",
             kKfcMediaTileTitleId, errno);
    return false;
  }

  const auto fn_inst = reinterpret_cast<InstallDirFn>(kernel_dynlib_resolve(
      me, handle, mediatile_detail::kNidAppInstInstallTitleDir));
  if (!fn_inst) {
    // Intentionally do NOT fall back to sceAppInstUtilAppInstallAll here.
    // AppInstallAll batch-promotes every entry under /user/app into app.db,
    // including foreign, eboot-less launcher stubs such as HyperMount's
    // FAKE10101 tile. The firmware cannot cleanly promote those (InsertContentInfo
    // fails with 0x80f5000c), so AppBrowse flags /app.db as corrupt and ShellUI
    // reboots to rebuild it -- which wipes our tile and makes the store
    // re-register on the next launch, producing an endless corruption loop.
    // InstallTitleDir below is scoped to our own KFCS00001 title only, so it
    // never touches sibling entries. If it is unavailable, skip registration
    // rather than risk corrupting the user's app database.
    LOG_WARN("Media tab tile: sceAppInstUtilInstallTitleDir unavailable; "
             "skipping tile registration (AppInstallAll fallback removed to "
             "avoid app.db corruption)");
    return false;
  }
  rc = fn_inst(kKfcMediaTileTitleId, "/user/app/", nullptr);

  if (rc == 0) {
    (void)mediatile_detail::write_file_bytes(marker_path, "1\n", 2);
    LOG_INFO("Media tab tile registered: %s (%s -> http://127.0.0.1:%u/)",
             kKfcMediaTileTitleId, kKfcMediaTileTitleName,
             static_cast<unsigned>(web_port));
    return true;
  }
  LOG_WARN("Media tab tile registration failed for %s (rc=0x%08x)",
           kKfcMediaTileTitleId, static_cast<unsigned>(rc));
  return false;
}

} // namespace homebrew_tab
