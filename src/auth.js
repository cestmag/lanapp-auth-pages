import { AuthClient } from '@supabase/auth-js';

const root = new URL('../', import.meta.url);
const byId = id => document.getElementById(id);
const status = byId('status');
let client;
let config;
let currentUserId;
let authorizationId;

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
  status.hidden = false;
}

function pageUrl(path) {
  const url = new URL(path, root);
  url.searchParams.set('authorization_id', authorizationId);
  return url.href;
}

function getAuthorizationId() {
  const ids = new URL(location.href).searchParams.getAll('authorization_id');
  if (ids.length !== 1 || !/^[a-zA-Z0-9_-]{1,200}$/.test(ids[0])) {
    throw new Error('ChatGPTのWordMemorizz接続画面から、連携を開始してください。');
  }
  return ids[0];
}

function callbackUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || !config.allowedCallbackOrigins.includes(url.origin)) {
    throw new Error('接続先を確認できません。ChatGPTから連携をやり直してください。');
  }
  if (!config.allowedCallbackUrls?.some(value => {
    const allowed = new URL(value);
    return allowed.origin === url.origin && allowed.pathname === url.pathname;
  })) throw new Error('登録された接続先と一致しません。ChatGPTから連携をやり直してください。');
  return url;
}

function redirectToClient(value, expectedCallback) {
  const url = callbackUrl(value);
  if (expectedCallback) {
    const expected = callbackUrl(expectedCallback);
    if (url.origin !== expected.origin || url.pathname !== expected.pathname) {
      throw new Error('接続先が一致しません。ChatGPTから連携をやり直してください。');
    }
  }
  location.replace(url.href);
}

async function verifiedUser() {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

function friendlyError(error) {
  if (error?.code === 'feature_disabled') return '現在、連携の設定を準備しています。しばらくしてからChatGPTで接続をやり直してください。';
  return '連携リクエストを確認できませんでした。有効期限が切れた場合は、ChatGPTから接続をやり直してください。';
}

async function loginPage() {
  if (await verifiedUser()) { location.replace(pageUrl('oauth/consent/')); return; }
  status.hidden = true;
  const form = byId('login-form');
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = byId('login-button');
    button.disabled = true;
    message('ログインしています…');
    try {
      const { error } = await client.auth.signInWithPassword({ email: byId('email').value.trim(), password: byId('password').value });
      byId('password').value = '';
      if (error) {
        message(error.status === 429 ? '試行回数が多いため、少し時間をおいてお試しください。' : 'ログインできませんでした。メールアドレス・パスワードと、メール認証が完了しているかを確認してください。', true);
        return;
      }
      if (!await verifiedUser()) throw new Error('ログイン状態を確認できませんでした。もう一度お試しください。');
      location.replace(pageUrl('oauth/consent/'));
    } catch {
      byId('password').value = '';
      message('ログインを完了できませんでした。通信状態を確認して、もう一度お試しください。', true);
    } finally { button.disabled = false; }
  });
}

async function consentPage() {
  const user = await verifiedUser();
  if (!user) { location.replace(pageUrl('login/')); return; }
  currentUserId = user.id;
  const switchButton = byId('switch-account');
  switchButton.hidden = false;
  switchButton.addEventListener('click', async () => {
    setBusy(true);
    // Only clear this browser session; Android and existing OAuth grants stay signed in.
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) { message('ログアウトできませんでした。もう一度お試しください。', true); setBusy(false); return; }
    location.replace(pageUrl('login/'));
  });

  const { data, error } = await client.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) { message(friendlyError(error), true); return; }
  // Even an already-approved authorization requires a click, so the account is visible.
  if (!('authorization_id' in data)) {
    if (!config.allowedClientIds.length) { message('現在、連携の設定を準備しています。', true); return; }
    callbackUrl(data.redirect_url);
    byId('account-email').textContent = user.email ?? 'ログイン中のアカウント';
    byId('client-name').textContent = '許可済みの連携先';
    byId('callback-host').textContent = callbackUrl(data.redirect_url).host;
    byId('consent-details').hidden = false;
    message('このアカウントは連携を許可済みです。確認してChatGPTに戻ってください。');
    byId('approve').textContent = '確認してChatGPTに戻る';
    byId('deny').hidden = true;
    byId('approve').addEventListener('click', async () => {
      setBusy(true);
      const current = await verifiedUser();
      if (!current || current.id !== currentUserId) { failClosed(); return; }
      try { redirectToClient(data.redirect_url); }
      catch (error) { message(error.message, true); }
    });
    return;
  }
  if (data.authorization_id !== authorizationId || data.user.id !== user.id || !config.allowedClientIds.includes(data.client.id)) {
    message('この接続は現在利用できません。ChatGPTのWordMemorizz接続画面からやり直してください。', true);
    return;
  }
  const callback = callbackUrl(data.redirect_uri);
  byId('client-name').textContent = data.client.name;
  byId('account-email').textContent = user.email ?? data.user.email;
  byId('callback-host').textContent = callback.host;
  if (data.scope?.trim()) {
    byId('scopes').textContent = data.scope;
    byId('scope-row').hidden = false;
  }
  byId('consent-details').hidden = false;
  status.hidden = true;
  byId('approve').addEventListener('click', () => decide('approve', data.redirect_uri));
  byId('deny').addEventListener('click', () => decide('deny', data.redirect_uri));
}

function setBusy(busy) {
  document.querySelectorAll('button').forEach(button => { button.disabled = busy; });
}

function failClosed() {
  byId('consent-details').hidden = true;
  message('ログイン中のアカウントが変わりました。ChatGPTから連携をやり直してください。', true);
  setBusy(false);
}

async function decide(action, expectedCallback) {
  setBusy(true);
  message(action === 'approve' ? '連携を許可しています…' : '連携をキャンセルしています…');
  try {
    const user = await verifiedUser();
    if (!user || user.id !== currentUserId) { failClosed(); return; }
    const method = action === 'approve' ? 'approveAuthorization' : 'denyAuthorization';
    const { data, error } = await client.auth.oauth[method](authorizationId, { skipBrowserRedirect: true });
    if (error || !data?.redirect_url) { message(friendlyError(error), true); return; }
    redirectToClient(data.redirect_url, expectedCallback);
  } catch { message('連携を完了できませんでした。ChatGPTから接続をやり直してください。', true); }
  finally { setBusy(false); }
}

async function start() {
  try {
    if (window.self !== window.top) throw new Error('この画面をブラウザの新しいタブで開いてください。');
    authorizationId = getAuthorizationId();
    const response = await fetch(new URL('assets/auth-config.json', root), { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error('接続設定を読み込めませんでした。時間をおいて再度お試しください。');
    config = await response.json();
    if (config.connectionReady !== true) throw new Error('現在、連携の設定を準備しています。しばらくしてからChatGPTで接続をやり直してください。');
    if (!Array.isArray(config.allowedClientIds) || !Array.isArray(config.allowedCallbackOrigins)) throw new Error('接続設定を確認できませんでした。');
    if (!config.publishableKey?.startsWith('sb_publishable_')) throw new Error('現在、連携の設定を準備しています。しばらくしてからChatGPTで接続をやり直してください。');
    client = { auth: new AuthClient({
      url: `${config.supabaseUrl}/auth/v1`,
      headers: { apikey: config.publishableKey },
      storage: window.sessionStorage,
      storageKey: 'lanpraque-wordmemorizz-oauth',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    }) };
    if (document.body.dataset.page === 'login') await loginPage();
    else await consentPage();
  } catch (error) {
    message(error instanceof Error ? error.message : 'ページを読み込めませんでした。再度お試しください。', true);
  }
}

start();
