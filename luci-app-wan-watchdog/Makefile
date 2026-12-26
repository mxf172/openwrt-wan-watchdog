#
# WAN watchdog (daemon + LuCI app)
#
# 纯脚本包，无编译产物；OpenWrt 24.10/25.x 构建系统默认使用 apk 打包，
# 因此该 Makefile 编译产物即为 .apk。
#
include $(TOPDIR)/rules.mk

PKG_NAME:=wan-watchdog
PKG_VERSION:=1.1.1
PKG_RELEASE:=1
PKG_LICENSE:=MIT
PKG_MAINTAINER:=wan-watchdog

include $(INCLUDE_DIR)/package.mk

# 纯脚本包，无源码需要编译
define Build/Compile
endef

define Package/wan-watchdog
  SECTION:=net
  CATEGORY:=Network
  TITLE:=WAN connectivity watchdog (auto reboot / poweroff on failure)
  PKGARCH:=all
  DEPENDS:=+ubus
endef

define Package/wan-watchdog/description
  Periodically checks whether the WAN interface has Internet access.
  After start_delay seconds from boot and every interval seconds later,
  the daemon reboots the router when the link is down and powers it off
  after max_reboots consecutive unsuccessful reboots.
endef

define Package/wan-watchdog/conffiles
/etc/config/wan-watchdog
endef

define Package/wan-watchdog/install
	$(INSTALL_DIR) $(1)/etc/config
	$(INSTALL_CONF) ./files/etc/config/wan-watchdog $(1)/etc/config/
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) ./files/etc/init.d/wan-watchdog $(1)/etc/init.d/
	$(INSTALL_DIR) $(1)/usr/sbin
	$(INSTALL_BIN) ./files/usr/sbin/wan-watchdog $(1)/usr/sbin/
endef

define Package/luci-app-wan-watchdog
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=LuCI support for WAN watchdog
  PKGARCH:=all
  DEPENDS:=+wan-watchdog +luci-base
endef

define Package/luci-app-wan-watchdog/description
  Simple LuCI page for status and settings of the WAN watchdog.
endef

# rpcd 在装包前就已启动，需要重新加载才能让新 ACL 生效
define Package/luci-app-wan-watchdog/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	/etc/init.d/rpcd reload >/dev/null 2>&1 || /etc/init.d/rpcd restart >/dev/null 2>&1
}
exit 0
endef

define Package/luci-app-wan-watchdog/install
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/wan-watchdog
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/wan-watchdog/overview.js \
		$(1)/www/luci-static/resources/view/wan-watchdog/
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) ./root/usr/share/luci/menu.d/luci-app-wan-watchdog.json \
		$(1)/usr/share/luci/menu.d/
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/luci-app-wan-watchdog.json \
		$(1)/usr/share/rpcd/acl.d/
endef

$(eval $(call BuildPackage,wan-watchdog))
$(eval $(call BuildPackage,luci-app-wan-watchdog))
