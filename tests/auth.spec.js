import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const root = '/lanapp-auth-pages/';
const id = 'f4f5204c-3f00-4c11-a7ca-79a08f951aab';
const clientId = '49a1d0c7-744d-4af5-a2ad-c8404894c089';
const user = { id: '4d71ec88-b96d-444d-b3eb-e5fd584513bb', email: 'test@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const callback = 'https://chatgpt.com/connector_platform/oauth/callback';
const config = JSON.parse(await readFile(new URL('../assets/auth-config.json', import.meta.url), 'utf8'));
const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = `${encoded({ alg: 'HS256', typ: 'JWT' })}.${encoded({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })}.test-signature`;
const session = { access_token: token, refresh_token: 'fake-refresh-token', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user };

async function setup(page, { signedIn = true, details = {}, loginError = false, configPatch = {} } = {}) {
  const calls = [];
  let currentUser = user;
  await page.route('**/assets/auth-config.json', route => route.fulfill({ json: { ...config, publishableKey: 'sb_publishable_browser-test', connectionReady: true, allowedClientIds: [clientId], allowedCallbackUrls: [callback], ...configPatch } }));
  await page.route('https://chatgpt.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Returned to ChatGPT</h1>' }));
  await page.route('https://toofxkyyxhgvnwpgeyvn.supabase.co/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push({ path, method: request.method(), body: request.postDataJSON(), url: request.url() });
    if (path === '/auth/v1/user') { await route.fulfill({ json: currentUser }); return; }
    if (path === '/auth/v1/token') {
      await route.fulfill(loginError ? { status: 400, json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } } : { json: session });
      return;
    }
    if (path === '/auth/v1/logout') { await route.fulfill({ status: 204 }); return; }
    if (path === `/auth/v1/oauth/authorizations/${id}`) {
      await route.fulfill({ json: { authorization_id: id, redirect_uri: callback, client: { id: clientId, name: 'ChatGPT Test', uri: 'https://chatgpt.com', logo_uri: '' }, user, scope: 'email', ...details } });
      return;
    }
    if (path === `/auth/v1/oauth/authorizations/${id}/consent`) {
      const action = request.postDataJSON().action;
      await route.fulfill({ json: { redirect_url: `${callback}?${action === 'approve' ? 'code=fake-code' : 'error=access_denied'}&state=fake-state` } });
      return;
    }
    await route.fulfill({ status: 400, json: { message: 'Unexpected test request' } });
  });
  if (signedIn) await page.addInitScript(value => {
    if (!sessionStorage.getItem('test-seeded')) {
      sessionStorage.setItem('test-seeded', 'true');
      sessionStorage.setItem('lanpraque-wordmemorizz-oauth', JSON.stringify(value));
    }
  }, session);
  return { calls, changeUser(value) { currentUser = value; } };
}

test('direct visits and ambiguous IDs do not expose a login form', async ({ page }) => {
  const { calls } = await setup(page, { signedIn: false });
  for (const query of ['', '?authorization_id=a&authorization_id=b', '?authorization_id=%3Cscript%3E']) {
    await page.goto(`${root}login/${query}`);
    await expect(page.getByRole('status')).toContainText('接続画面から');
    await expect(page.locator('#login-form')).toBeHidden();
  }
  expect(calls).toHaveLength(0);
});

test('login preserves the authorization request without putting credentials in the URL', async ({ page }) => {
  const { calls } = await setup(page, { signedIn: false });
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page).toHaveURL(new RegExp(`/login/\\?authorization_id=${id}$`));
  await page.getByLabel('メールアドレス').fill(user.email);
  await page.getByLabel('パスワード', { exact: true }).fill('test-only-password');
  await page.getByRole('button', { name: 'ログインして次へ' }).click();
  await expect(page.locator('#account-email')).toHaveText(user.email);
  expect(page.url()).not.toContain('password');
  expect(page.url()).not.toContain('token');
  expect(calls.find(call => call.path === '/auth/v1/token').body.password).toBe('test-only-password');
  expect(calls.filter(call => call.path.endsWith('/consent'))).toHaveLength(0);
});

test('failed login clears the password and keeps the form usable', async ({ page }) => {
  await setup(page, { signedIn: false, loginError: true });
  await page.goto(`${root}login/?authorization_id=${id}`);
  await page.getByLabel('メールアドレス').fill(user.email);
  await page.getByLabel('パスワード', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'ログインして次へ' }).click();
  await expect(page.getByRole('status')).toContainText('ログインできませんでした');
  await expect(page.getByLabel('パスワード', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'ログインして次へ' })).toBeEnabled();
});

for (const action of ['approve', 'deny']) test(`consent ${action} is sent only after the user clicks`, async ({ page }) => {
  const { calls } = await setup(page);
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page.locator('#account-email')).toHaveText(user.email);
  expect(calls.filter(call => call.path.endsWith('/consent'))).toHaveLength(0);
  await page.getByRole('button', { name: action === 'approve' ? '連携を許可' : 'キャンセル', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(action === 'approve' ? 'code=fake-code' : 'error=access_denied'));
  expect(calls.find(call => call.path.endsWith('/consent')).body).toEqual({ action });
});

for (const [name, details] of [
  ['unregistered client', { client: { id: 'unregistered', name: 'Unknown' } }],
  ['different account', { user: { ...user, id: 'another-user' } }],
  ['different request', { authorization_id: 'another-request' }],
  ['unsafe callback', { redirect_uri: 'https://example.com/callback' }],
  ['another ChatGPT connection callback', { redirect_uri: 'https://chatgpt.com/connector/oauth/someone-else' }],
]) test(`rejects ${name}`, async ({ page }) => {
  const { calls } = await setup(page, { details });
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page.getByRole('status')).toHaveClass(/error/);
  await expect(page.locator('#consent-details')).toBeHidden();
  expect(calls.filter(call => call.path.endsWith('/consent'))).toHaveLength(0);
});

test('account changes before approval fail closed', async ({ page }) => {
  const context = await setup(page);
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page.locator('#account-email')).toHaveText(user.email);
  context.changeUser({ ...user, id: 'another-user', email: 'other@example.com' });
  await page.getByRole('button', { name: '連携を許可', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('アカウントが変わりました');
  expect(context.calls.filter(call => call.path.endsWith('/consent'))).toHaveLength(0);
});

test('switching accounts signs out only the web session', async ({ page }) => {
  const { calls } = await setup(page);
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page.locator('#account-email')).toHaveText(user.email);
  await page.getByRole('button', { name: '別のアカウントでログイン' }).click();
  await expect(page.locator('#login-form')).toBeVisible();
  expect(calls.find(call => call.path === '/auth/v1/logout').url).toContain('scope=local');
});

test('client names are rendered as text and mobile layout has no horizontal overflow', async ({ page }) => {
  await setup(page, { details: { client: { id: clientId, name: '<img src=x onerror=alert(1)>' } } });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page.locator('#client-name')).toHaveText('<img src=x onerror=alert(1)>');
  expect(await page.locator('#client-name img').count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/consent-mobile.png', fullPage: true });
});

test('the existing Site URL can reach consent through the compatibility path', async ({ page }) => {
  await setup(page, { signedIn: false });
  await page.goto(`${root}confirmed/oauth/consent/?authorization_id=${id}`);
  await expect(page).toHaveURL(new RegExp(`/login/\\?authorization_id=${id}$`));
  await expect(page.locator('#login-form')).toBeVisible();
  await page.screenshot({ path: 'test-results/login-desktop.png', fullPage: true });
});

test('the published empty client list cannot approve a connection', async ({ page }) => {
  const { calls } = await setup(page, { configPatch: { allowedClientIds: [] } });
  await page.goto(`${root}oauth/consent/?authorization_id=${id}`);
  await expect(page.getByRole('status')).toHaveClass(/error/);
  await expect(page.locator('#approve')).toBeHidden();
  expect(calls.filter(call => call.path.endsWith('/consent'))).toHaveLength(0);
});

test('a missing publishable key fails closed without contacting Auth', async ({ page }) => {
  const { calls } = await setup(page, { signedIn: false, configPatch: { publishableKey: '' } });
  await page.goto(`${root}login/?authorization_id=${id}`);
  await expect(page.getByRole('status')).toContainText('設定を準備しています');
  await expect(page.locator('#login-form')).toBeHidden();
  expect(calls).toHaveLength(0);
});

test('the connection remains disabled until database permissions are ready', async ({ page }) => {
  const { calls } = await setup(page, { signedIn: false, configPatch: { connectionReady: false } });
  await page.goto(`${root}login/?authorization_id=${id}`);
  await expect(page.getByRole('status')).toContainText('設定を準備しています');
  await expect(page.locator('#login-form')).toBeHidden();
  expect(calls).toHaveLength(0);
});
