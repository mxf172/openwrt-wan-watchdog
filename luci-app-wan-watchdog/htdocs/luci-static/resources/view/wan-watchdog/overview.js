'use strict';
'require view';
'require form';
'require fs';
'require uci';
'require ui';
'require poll';

function pad2(n) {
	return (n < 10 ? '0' : '') + n;
}

function fmtTs(ts) {
	var n = parseInt(ts, 10) || 0;
	if (!n)
		return '-';
	var d = new Date(n * 1000);
	return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
		pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

var lastError = null;

// 通过执行 wan-watchdog status 读取状态：
// /var/run 是指向 /tmp 的符号链接，rpcd 的 file read 按真实路径校验 ACL 会一直“没有权限”，
// 走 exec 可以绕开该限制（exec 权限已在本应用 ACL 中授权）。
function readStatus() {
	return fs.exec('/usr/sbin/wan-watchdog', [ 'status' ]).then(function(res) {
		if (res.code != 0)
			throw new Error((res.stderr || '').trim() || ('exit ' + res.code));
		var st = JSON.parse(res.stdout || '{}');
		lastError = null;
		return (st && st.result) ? st : null;
	}).catch(function(err) {
		lastError = String((err && err.message) || err || '');
		return null;
	});
}

var REASONS = {
	'ok': '正常',
	'no-default-route': '无默认路由（WAN 未拨号/未联网）',
	'wan-no-carrier': 'WAN 物理口无载波（网线/光猫未连接）',
	'wan-link-down': 'WAN 接口未就绪（无地址或未 up）',
	'ping-failed': 'Ping 全部探测目标失败',
	'dns-failed': 'DNS 解析失败'
};

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('wan-watchdog'),
			readStatus()
		]);
	},

	row: function(title, node) {
		return E('tr', { 'class': 'tr' }, [
			E('td', { 'class': 'td', 'width': '33%' }, title),
			E('td', { 'class': 'td' }, node)
		]);
	},

	update: function(st) {
		var el = this.statusEl;
		if (!el)
			return;

		var known = !!st;
		var online = known && st.result == 'online';
		var waiting = known && st.result == 'waiting';
		var off = known && st.result == 'disabled';
		var running = known && st.enabled == 1 && !off;

		if (el.master) {
			el.master.checked = running;
			el.masterLabel.textContent = running ? _('已开启') : _('已关闭');
		}

		el.state.textContent = !known ? (lastError ? _('读取状态失败') : _('未知')) :
			online ? _('正常') :
			waiting ? _('等待首次检测') :
			off ? _('已关闭') : _('无网络');
		el.state.className = 'label ' + (!known || off ? '' : (online ? 'success' : (waiting ? '' : 'danger')));

		el.reason.textContent = !known
			? (lastError || '-')
			: ((st.reason && st.reason != 'ok')
				? (_(REASONS[st.reason] || st.reason) + ' (' + st.reason + ')')
				: '-');
		el.iface.textContent = (st && st.iface) ? st.iface : '-';
		el.l3.textContent = (st && st.l3_device) ? st.l3_device : '-';
		el.phys.textContent = (st && st.phys) ? st.phys : '-';
		el.checked.textContent = fmtTs(st && st.last_check);
		el.next.textContent = fmtTs(st && st.next_check);
		el.count.textContent = known ? (st.reboot_count + ' / ' + st.max_reboots) : '-';
		el.reboot.textContent = fmtTs(st && st.last_reboot);
		el.probe.textContent = (st && st.last_probe) ? st.last_probe : '-';
	},

	refresh: function() {
		return readStatus().then(function(st) {
			this.update(st);
		}.bind(this));
	},

	exec: function(args, okMsg) {
		return fs.exec('/usr/sbin/wan-watchdog', args).then(function(res) {
			var out = (res.stdout || '').trim() || (res.stderr || '').trim() || okMsg || '';
			ui.addNotification(null, E('p', {}, out.replace(/\n/g, ' / ')), res.code ? 'warning' : 'info');
			return this.refresh();
		}.bind(this)).catch(function(err) {
			ui.addNotification(null, E('p', {}, String(err)), 'error');
		});
	},

	handleSwitch: function(ev) {
		var on = ev.target.checked;
		return this.exec([ 'switch', on ? 'on' : 'off' ],
			on ? _('守护已开启') : _('守护已关闭'));
	},

	handleCheck: function() {
		return this.exec([ 'check' ], _('检测完成'));
	},

	handleProbe: function() {
		return this.exec([ 'probe' ], _('探测完成'));
	},

	handleReset: function() {
		return this.exec([ 'reset' ], _('重启计数已清零'));
	},

	render: function(data) {
		var st = data[1];

		this.statusEl = {
			state: E('span', { 'class': 'label' }, '-'),
			reason: E('span', {}, '-'),
			iface: E('span', {}, '-'),
			l3: E('span', {}, '-'),
			phys: E('span', {}, '-'),
			checked: E('span', {}, '-'),
			next: E('span', {}, '-'),
			count: E('span', {}, '-'),
			reboot: E('span', {}, '-'),
			probe: E('span', {}, '-'),
			master: null,
			masterLabel: null
		};

		this.statusEl.master = E('input', {
			'type': 'checkbox',
			'class': 'cbi-input-checkbox',
			'click': ui.createHandlerFn(this, 'handleSwitch')
		});

		this.statusEl.masterLabel = E('span', { 'style': 'margin-left:.6em' }, '-');

		var statusSection = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('运行状态')),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('主开关')),
				E('div', { 'class': 'cbi-value-field' }, [
					this.statusEl.master,
					this.statusEl.masterLabel
				])
			]),
			E('table', { 'class': 'table' }, [
				this.row(_('外网状态'), this.statusEl.state),
				this.row(_('失败原因'), this.statusEl.reason),
				this.row(_('逻辑接口'), this.statusEl.iface),
				this.row(_('L3 设备'), this.statusEl.l3),
				this.row(_('物理端口'), this.statusEl.phys),
				this.row(_('最近检测'), this.statusEl.checked),
				this.row(_('下次检测'), this.statusEl.next),
				this.row(_('连续重启'), this.statusEl.count),
				this.row(_('最近重启'), this.statusEl.reboot),
				this.row(_('探测目标'), this.statusEl.probe)
			])
		]);

		var actions = E('div', { 'class': 'cbi-page-actions' }, [
			E('button', {
				'class': 'cbi-button cbi-button-action',
				'click': ui.createHandlerFn(this, 'handleCheck')
			}, _('立即检测')),
			' ',
			E('button', {
				'class': 'cbi-button cbi-button-action',
				'click': ui.createHandlerFn(this, 'handleProbe')
			}, _('重新探测 WAN 接口')),
			' ',
			E('button', {
				'class': 'cbi-button cbi-button-reset',
				'click': ui.createHandlerFn(this, 'handleReset')
			}, _('清零重启计数'))
		]);

		var m = new form.Map('wan-watchdog', _('WAN 网络守护'),
			_('开机后等待“启动延时”再做第一次检测，之后按“检测周期”重复检测。' +
			  '检测失败会重启系统，连续重启达到“最大连续重启次数”仍无外网则关机；' +
			  '任意一次检测恢复正常则重启计数自动清零。WAN 接口选 auto 时自动探测默认路由并把物理端口绑定为检测对象。'));

		var s = m.section(form.TypedSection, 'wan-watchdog');
		s.anonymous = true;

		var o = s.option(form.Value, 'iface', _('WAN 接口'),
			_('auto = 自动探测（推荐）；也可填 netifd 逻辑接口名，如 wan'));
		o.default = 'auto';
		o.rmempty = false;

		o = s.option(form.Value, 'start_delay', _('启动延时（秒）'),
			_('开机后等待多久开始第一次检测，默认 60'));
		o.datatype = 'uinteger';
		o.default = '60';

		o = s.option(form.Value, 'interval', _('检测周期（秒）'),
			_('14400 秒 = 4 小时'));
		o.datatype = 'uinteger';
		o.default = '14400';

		o = s.option(form.Value, 'max_reboots', _('最大连续重启次数'),
			_('连续重启达到该次数仍无外网则关机，默认 5'));
		o.datatype = 'uinteger';
		o.default = '5';

		o = s.option(form.DynamicList, 'hosts', _('Ping 探测目标'),
			_('任意一个地址可达即视为外网正常'));
		o.default = '223.5.5.5';
		o.rmempty = false;

		o = s.option(form.DynamicList, 'dns_probe', _('DNS 解析目标'),
			_('解析成功才视为外网正常，留空则不做 DNS 检查'));
		o.default = 'www.baidu.com';

		o = s.option(form.Value, 'ping_count', _('Ping 次数'));
		o.datatype = 'uinteger';
		o.default = '3';

		o = s.option(form.Value, 'ping_timeout', _('Ping 超时（秒）'));
		o.datatype = 'uinteger';
		o.default = '5';

		o = s.option(form.Value, 'reboot_delay', _('重启前等待（秒）'));
		o.datatype = 'uinteger';
		o.default = '10';

		poll.add(function() {
			return this.refresh();
		}.bind(this), 15);

		this.update(st);

		return m.render().then(function(formNode) {
			return E([], [ statusSection, formNode, actions ]);
		});
	}
});
