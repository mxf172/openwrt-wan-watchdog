'use strict';
'require view';
'require form';
'require fs';
'require uci';
'require ui';
'require poll';

var STATUS_FILE = '/var/run/wan-watchdog.status';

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

function readStatus() {
	return fs.read(STATUS_FILE).then(function(raw) {
		return JSON.parse(raw);
	}).catch(function() {
		return null;
	});
}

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

		var online = (st && st.result === 'online');
		var known = !!st;

		el.state.textContent = !known ? _('未知') : (online ? _('正常') : _('无网络'));
		el.state.className = !known ? 'label' : (online ? 'label success' : 'label danger');

		el.reason.textContent = (st && st.reason && st.reason !== 'ok') ? st.reason : '-';
		el.checked.textContent = fmtTs(st && st.last_check);
		el.next.textContent = fmtTs(st && st.next_check);
		el.count.textContent = known ? (st.reboot_count + ' / ' + st.max_reboots) : '-';
		el.reboot.textContent = fmtTs(st && st.last_reboot);
		el.probe.textContent = (st && st.last_probe) ? st.last_probe : '-';
		el.iface.textContent = (st && st.iface) ? st.iface : '-';
	},

	refresh: function() {
		return readStatus().then(function(st) {
			this.update(st);
		}.bind(this));
	},

	handleCheck: function() {
		ui.showModal(_('正在检测'), [
			E('p', { 'class': 'spinning' }, _('正在检测 WAN 外网连通性…'))
		]);

		return fs.exec('/usr/sbin/wan-watchdog', [ 'check' ]).then(function(res) {
			ui.hideModal();
			var out = (res.stdout || '').trim() || (res.stderr || '').trim() || _('无输出');
			ui.addNotification(null, E('p', {}, out), res.code ? 'warning' : 'info');
			return this.refresh();
		}.bind(this)).catch(function(err) {
			ui.hideModal();
			ui.addNotification(null, E('p', {}, String(err)), 'error');
		});
	},

	handleReset: function() {
		return fs.exec('/usr/sbin/wan-watchdog', [ 'reset' ]).then(function(res) {
			ui.addNotification(null, E('p', {}, _('重启计数已清零')), 'info');
			return this.refresh();
		}.bind(this)).catch(function(err) {
			ui.addNotification(null, E('p', {}, String(err)), 'error');
		});
	},

	handleRestart: function() {
		return fs.exec('/etc/init.d/wan-watchdog', [ 'restart' ]).then(function() {
			ui.addNotification(null, E('p', {}, _('守护服务已重启，将在启动延时后开始检测')), 'info');
			return this.refresh();
		}.bind(this)).catch(function(err) {
			ui.addNotification(null, E('p', {}, String(err)), 'error');
		});
	},

	render: function(data) {
		this.statusEl = {
			state: E('span', { 'class': 'label' }, '-'),
			reason: E('span', {}, '-'),
			checked: E('span', {}, '-'),
			next: E('span', {}, '-'),
			count: E('span', {}, '-'),
			reboot: E('span', {}, '-'),
			probe: E('span', {}, '-'),
			iface: E('span', {}, '-')
		};

		var statusSection = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('运行状态')),
			E('table', { 'class': 'table' }, [
				this.row(_('外网状态'), this.statusEl.state),
				this.row(_('失败原因'), this.statusEl.reason),
				this.row(_('WAN 接口'), this.statusEl.iface),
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
				'class': 'cbi-button cbi-button-reset',
				'click': ui.createHandlerFn(this, 'handleReset')
			}, _('清零重启计数')),
			' ',
			E('button', {
				'class': 'cbi-button cbi-button-apply',
				'click': ui.createHandlerFn(this, 'handleRestart')
			}, _('重启守护服务'))
		]);

		var m = new form.Map('wan-watchdog', _('WAN 网络守护'),
			_('开机后等待“启动延时”再做第一次检测，之后按“检测周期”重复检测。' +
			  '检测失败会重启系统，连续重启达到“最大连续重启次数”仍无外网则关机；' +
			  '任意一次检测恢复正常则重启计数自动清零。'));

		var s = m.section(form.TypedSection, 'wan-watchdog');
		s.anonymous = true;

		var o = s.option(form.Flag, 'enabled', _('启用守护'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.Value, 'iface', _('WAN 接口'),
			_('netifd 逻辑接口名，一般为 wan'));
		o.default = 'wan';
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

		this.update(data[1]);

		return m.render().then(function(formNode) {
			return E([], [ statusSection, formNode, actions ]);
		});
	}
});
