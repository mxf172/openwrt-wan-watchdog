# wan-watchdog

OpenWrt / ImmortalWrt 的 WAN 外网守护：定时检测 WAN 是否真的能上网，断网自动重启，连续重启仍无网则关机。

适用于 aarch64（Cortex-A53）等平台，纯 shell 实现、无内核模块依赖，apk 包架构为 `all`，可直接装在 OpenWrt 24.10+ / 25.x / ImmortalWrt snapshot 上。

## 功能

- **开机自动检测**：开机等待 `start_delay`（默认 60 秒）后做第一次检测，之后每 `interval`（默认 14400 秒 = 4 小时）检测一次。
- **多级判定**：默认路由 → WAN 物理口载波 → L3 设备地址 / netifd 状态 → Ping 探测 → DNS 解析，全部通过才算“有外网”。
- **断网自动重启**：检测失败即重启系统；连续重启达到 `max_reboots`（默认 5 次）仍无外网则执行关机。
- **恢复即清零**：任意一次检测恢复正常，重启计数立即归零，不再触发重启。
- **WAN 接口自动探测并绑定**：`iface=auto` 时从默认路由反查 netifd 逻辑接口、L3 设备（如 `pppoe-wan`）和物理端口（如 `wan`），并把物理口作为检测对象，不依赖固定接口名。
- **LuCI 简约界面**：主开关一键启停、实时状态（外网状态/失败原因/逻辑接口/L3 设备/物理端口/最近与下次检测/连续重启次数）、参数配置、立即检测、重新探测接口、清零计数。
- **状态持久化**：重启计数写在 `/etc/wan-watchdog/state`，掉电、重启都不丢。

## 安装

从 [Releases](../../releases) 下载两个 apk 并安装：

```sh
apk add --allow-untrusted /tmp/wan-watchdog-<版本>.apk /tmp/luci-app-wan-watchdog-<版本>.apk

/etc/init.d/wan-watchdog enable
/etc/init.d/wan-watchdog start
```

安装后 LuCI 菜单：**服务 → WAN 网络守护**。

> 自编译包未签名，需 `--allow-untrusted`。
> 若更新后界面显示「读取状态失败 / 没有权限」，执行一次 `/etc/init.d/rpcd reload`（1.1.1 起安装脚本会自动做）。

## 配置

UCI 配置文件 `/etc/config/wan-watchdog`：

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `1` | 主开关，`0` 关闭守护（界面顶部开关即时生效） |
| `iface` | `auto` | `auto` = 自动探测；也可填固定 netifd 逻辑接口名（如 `wan`） |
| `start_delay` | `60` | 开机后等待多少秒做第一次检测 |
| `interval` | `14400` | 检测周期（秒），最小 60 |
| `max_reboots` | `5` | 连续重启上限，达到后仍无外网则关机 |
| `ping_count` | `3` | 单次 ping 发包数 |
| `ping_timeout` | `5` | 单次 ping 超时（秒） |
| `reboot_delay` | `10` | 触发重启前等待秒数 |
| `hosts` | `223.5.5.5` `119.29.29.29` `1.1.1.1` | Ping 探测目标，任意一个可达即可 |
| `dns_probe` | `www.baidu.com` | DNS 解析目标，留空则跳过 DNS 检查 |

命令行：

```sh
wan-watchdog check          # 立即检测一次（不重启），输出 ONLINE / OFFLINE(原因)
wan-watchdog probe          # 打印自动探测到的 iface / l3_device / phys / carrier
wan-watchdog status         # 输出状态 JSON
wan-watchdog switch on|off   # 主开关
wan-watchdog reset          # 清零连续重启计数

logread -e wan-watchdog     # 查看日志
```

## 失败原因对照

| reason | 含义 |
| --- | --- |
| `no-default-route` | 没有默认路由（WAN 未拨号 / 未获取地址） |
| `wan-no-carrier` | WAN 物理口无载波（网线或光猫未连接） |
| `wan-link-down` | L3 设备无地址或 netifd 接口未 up |
| `ping-failed` | 所有 ping 探测目标不可达 |
| `dns-failed` | 配置了 DNS 探测但全部解析失败 |

## 云编译

仓库内置 GitHub Actions（`.github/workflows/build-apk.yml`）：

- 手动触发：可填 `version`（`snapshot` 或具体版本号）、`target`（如 `qualcommax/ipq60xx`、`airoha/an7581`）、或直接给 `sdk_url`；
- 打 `v*` 标签触发：自动编译并创建 Release、上传两个 apk。

各平台 target 参考：

| 设备平台 | target |
| --- | --- |
| 高通 IPQ60xx | `qualcommax/ipq60xx` |
| 达发 Airoha AN7581 | `airoha/an7581`（目前仅 snapshot 有） |
| 联发科 MT798x | `mediatek/filogic` |
| 通用 ARMv8 虚拟机/设备 | `armsr/armv8` |

因为包是纯脚本、`PKGARCH:=all`，不同 target 编出的 apk 都能安装，换 target 只是让 SDK 与设备平台一致。

## 目录结构

```
luci-app-wan-watchdog/
├── Makefile                                  # 两个包: wan-watchdog / luci-app-wan-watchdog
├── files/etc/config/wan-watchdog             # UCI 默认配置
├── files/etc/init.d/wan-watchdog             # procd 服务
├── files/usr/sbin/wan-watchdog               # 守护主程序
├── htdocs/luci-static/resources/view/wan-watchdog/overview.js   # LuCI 页面
└── root/usr/share/{luci/menu.d,rpcd/acl.d}/  # 菜单与权限
```

## 注意

- 若 WAN 是 PPPoE 且拨号较慢，把「启动延时」调到 120~180 秒，避免开机首检误判。
- 关机依赖 `poweroff`，请确认设备支持软关机；不支持时会退化为 `halt`。
- 检测周期不宜设置过短，程序限制最小 60 秒。
