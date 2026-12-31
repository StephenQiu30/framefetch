import {
  call,
  downloadUrl,
  invitation,
  origin,
  permission,
  status,
  workId,
} from './client.js';

const el = (id) => document.getElementById(id);
const store = chrome.storage.session;
const pendingMessage = '本机已断开，服务端撤销待确认。可在终端撤销所有连接。';
let pair, tab, pending, latest, timer;
let busy = false;

el('version').textContent = chrome.runtime.getManifest().version;

function destination() {
  const code = invitation(el('invitation').value);
  el('connect').disabled = busy || !code;
  el('destination').textContent = code
    ? '核对本机目标  127.0.0.1:' + code.port
    : '仅连接 127.0.0.1，端口由配对码指定。';
}

function resetPrompt() {
  pending = null;
  el('prompt').hidden = true;
  el('prepare').hidden = false;
}

function setup(message, allowed = false) {
  clearInterval(timer);
  resetPrompt();
  pair = tab = latest = null;
  el('receipt').hidden = el('paired').hidden = true;
  el('file').removeAttribute('href');
  el('access').hidden = allowed;
  el('setup').hidden = !allowed;
  el('state').textContent = '未连接';
  el('state').removeAttribute('data-live');
  el('notice').textContent = message;
  el('invitation').value = '';
  destination();
}

async function forget(message) {
  setup(message);
  await store.remove('pair');
  await chrome.permissions.remove(permission).catch(() => false);
}

async function run(operation) {
  if (busy) return;
  busy = true;
  el('notice').textContent = '';
  for (const button of document.querySelectorAll('button'))
    button.disabled = true;
  try {
    await operation();
  } catch (error) {
    resetPrompt();
    if (['401', 'invalid'].includes(error.message)) {
      await forget(
        '无法核实连接或配对码已失效。请检查本机实例，重新生成配对码。',
      );
    } else if (error.message === 'tab' || error.message === '409') {
      el('eligible').hidden = true;
      el('notice').textContent =
        '页面已变化或确认已失效。请在目标作品页重新打开扩展。';
    } else {
      el('notice').textContent =
        '无法确认操作结果。请检查本机服务，重新打开扩展核对最近任务。';
      if (pair) {
        el('state').textContent = '待复核';
        el('state').removeAttribute('data-live');
        el('current').hidden = true;
      } else {
        setup(
          el('notice').textContent,
          await chrome.permissions.contains(permission),
        );
      }
    }
  } finally {
    busy = false;
    for (const button of document.querySelectorAll('button'))
      button.disabled = false;
    destination();
  }
}

async function current() {
  const [active] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (
    !active ||
    active.pendingUrl ||
    active.incognito ||
    active.status !== 'complete'
  )
    return null;
  const work = workId(active.url);
  return work ? { id: active.id, work } : null;
}

async function sameTab() {
  const now = await current();
  if (
    !now ||
    !tab ||
    now.id !== tab.id ||
    now.work !== tab.work ||
    document.hidden ||
    (pending && Date.parse(pending.expires_at) <= Date.now())
  ) {
    throw new Error('tab');
  }
}

function countdown() {
  if (!pair || busy) return;
  if (Date.parse(pair.expires_at) <= Date.now()) {
    void run(() => forget('连接已到期。请使用新配对码。'));
  } else if (pending) {
    const remaining = Math.ceil(
      (Date.parse(pending.expires_at) - Date.now()) / 1000,
    );
    if (remaining <= 0) {
      resetPrompt();
      el('notice').textContent = '确认已超时，未提交任务。';
    } else {
      el('countdown').textContent = '本次确认还剩 ' + remaining + ' 秒';
    }
  }
}

async function showReceipt() {
  el('receipt').hidden = !latest;
  el('file').hidden = true;
  el('file').removeAttribute('href');
  if (!latest) return;
  el('lastWork').textContent = latest.work;
  el('result').textContent = '正在核对任务…';
  const job = await status(pair, latest.id);
  const labels = {
    queued: '已排队',
    running: '正在处理',
    completed: '文件已就绪',
    failed: '未能交付文件',
  };
  const reasons = {
    identity_unavailable: '连接已失效',
    content_protected: '作品不允许下载',
    visibility_unverified: '无法核实公开许可',
    context_changed: '作品或规格已变化',
    duration_unverified: '无法核实原长',
    format_unavailable: '无完整音画文件',
  };
  el('result').textContent =
    reasons[job.error] || labels[job.status] || '结果待确认';
  el('jobId').textContent = job.id;
  if (job.status === 'completed' && job.result) {
    el('file').href = downloadUrl(pair, latest.id) + '/file';
    el('file').textContent =
      '领取 MP4 · ' + (job.result.size / 1048576).toFixed(1) + ' MB';
    el('file').hidden = false;
  }
}

async function showConnection() {
  el('access').hidden = true;
  el('setup').hidden = true;
  el('paired').hidden = false;
  el('current').hidden = true;
  el('address').textContent = new URL(origin(pair)).host;
  const info = await call(pair, 'resume');
  pair.expires_at = info.expires_at;
  el('state').textContent = '已连接';
  el('state').setAttribute('data-live', '');
  el('expires').textContent =
    new Date(info.expires_at).toLocaleTimeString('zh-CN', { hour12: false }) +
    ' 到期';
  latest = info.latest;
  timer = setInterval(countdown, 500);
  tab = await current();
  el('current').hidden = false;
  el('eligible').hidden = !tab;
  el('heading').textContent = tab ? 'Framatube 作品' : '等待作品页';
  el('hint').textContent = tab
    ? ''
    : '请在 Framatube 单个作品页打开扩展。其他公开链接可直接粘贴到工作台。';
  if (tab) el('work').textContent = tab.work;
  await showReceipt();
}

async function grant() {
  // Chrome can close the popup when its permission prompt opens. No
  // invitation has been entered yet, so reopening cannot lose the code.
  const allowed = await chrome.permissions.request(permission);
  setup(allowed ? '' : '未获得本机访问权限。未发送配对码。', allowed);
}

async function connect() {
  const code = invitation(el('invitation').value);
  if (!code) return;
  el('invitation').value = '';
  if (!(await chrome.permissions.contains(permission))) {
    setup('未获得本机访问权限。未发送配对码。');
    return;
  }
  const result = await call(code, 'exchange');
  pair = { ...code, token: result.token, expires_at: result.expires_at };
  origin(pair);
  await store.set({ pair });
  await showConnection();
}

async function disconnect() {
  const previous = pair;
  setup(pendingMessage);
  await store.set({ pair: null, revokePending: true });
  try {
    await call(previous, 'disconnect');
    await store.remove('revokePending');
    el('notice').textContent = '已断开，服务端已撤销本次连接。';
  } catch {
    el('notice').textContent = pendingMessage;
  } finally {
    await chrome.permissions.remove(permission).catch(() => false);
  }
}

function scope() {
  return { platform: 'framatube', action: 'save_public', work: tab.work };
}

async function prepare() {
  await sameTab();
  const response = await call(pair, 'prepare', scope(), sameTab);
  await sameTab();
  if (response.work !== tab.work) throw new Error('tab');
  pending = response;
  el('prepare').hidden = true;
  el('countdown').textContent = '仅允许这一次保存';
  el('prompt').hidden = false;
}

async function confirm() {
  if (!pending) return;
  const data = { ...scope(), request_id: pending.request_id };
  await sameTab();
  latest = await call(pair, 'confirm', data, sameTab);
  resetPrompt();
  await showReceipt();
}

async function cancel() {
  const request_id = pending?.request_id;
  resetPrompt();
  if (request_id) await call(pair, 'cancel', { request_id });
  el('notice').textContent = '已取消，未创建任务。';
}

el('invitation').addEventListener('input', destination);
for (const [name, action] of Object.entries({
  grant,
  remove: () => forget('本机访问权限已撤回。'),
  connect,
  disconnect,
  prepare,
  confirm,
  cancel,
  refresh: showReceipt,
})) {
  el(name).addEventListener('click', () => run(action));
}

chrome.tabs.onUpdated.addListener((id, change) => {
  if (tab?.id === id && (change.url || change.status === 'loading')) {
    const request_id = pending?.request_id;
    if (request_id && !busy) {
      void call(pair, 'cancel', { request_id }).catch(() => {});
    }
    tab = null;
    resetPrompt();
    el('eligible').hidden = true;
    el('notice').textContent = '当前页面已变化，请重新打开扩展。';
  }
});

// A second popup must not keep acting on a disconnected session.
store.onChanged.addListener((changes) => {
  if (pair && changes.pair && changes.pair.newValue?.pair_id !== pair.pair_id) {
    setup('连接已在其他窗口变更，请重新打开扩展。');
  }
});

void run(async () => {
  const saved = await store.get(['pair', 'revokePending']);
  const allowed = await chrome.permissions.contains(permission);
  if (!saved.pair)
    return setup(saved.revokePending ? pendingMessage : '', allowed);
  if (!allowed) return forget(pendingMessage);
  pair = saved.pair;
  await showConnection();
});
