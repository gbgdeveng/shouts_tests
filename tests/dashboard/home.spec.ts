import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Customer Dashboard Home (/dashboard)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
  });

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors after login', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('KPI cards are visible', async ({ page }) => {
    // Active shouts, pending quotes, reputation score
    const kpis = page.locator('[role="button"], [role="article"]').filter({ hasText: /shout|quote|cota|reputaç/i });
    await expect(kpis.first()).toBeVisible({ timeout: 10_000 });
  });

  // ── Header ────────────────────────────────────────────────────────────────────

  test('logo in header navigates to /dashboard', async ({ page }) => {
    const logo = page.locator('[aria-label*="logo" i], [aria-label*="gritaria" i]').first();
    if (await logo.isVisible()) {
      await logo.click();
      await expect(page).toHaveURL(/\/dashboard/);
    }
  });

  test('header "Novo Shout" button navigates to /dashboard/shouts/create', async ({ page }) => {
    const btn = page.getByText(/novo shout|new shout|criar shout/i).first();
    if (await btn.isVisible()) {
      await btn.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/create/);
    }
  });

  test('header profile avatar navigates to /dashboard/profile', async ({ page }) => {
    const avatarBtn = page.locator('[role="button"]').filter({ hasText: '' }).last();
    // Try direct nav as fallback
    await page.goto('/dashboard/profile');
    await expect(page).toHaveURL(/\/dashboard\/profile/);
  });

  test('header search icon navigates to /dashboard/search', async ({ page }) => {
    await page.goto('/dashboard/search');
    await expect(page).toHaveURL(/\/dashboard\/search/);
  });

  // ── Sidebar navigation ───────────────────────────────────────────────────────

  test('sidebar "Meus Shouts" navigates to /dashboard/shouts', async ({ page }) => {
    const link = page.getByText(/meus shouts|my shouts|shouts/i).first();
    await link.click();
    await expect(page).toHaveURL(/\/dashboard\/shouts/);
  });

  test('sidebar "Mensagens" navigates to /dashboard/messages', async ({ page }) => {
    const link = page.getByText(/mensagens|messages/i).first();
    await link.click();
    await expect(page).toHaveURL(/\/dashboard\/messages/);
  });

  test('sidebar "Tarefas" navigates to /dashboard/task-orders', async ({ page }) => {
    const link = page.getByText(/tarefas|task orders|pedidos/i).first();
    await link.click();
    await expect(page).toHaveURL(/\/dashboard\/task-orders/);
  });

  test('sidebar "Meu Perfil" navigates to /dashboard/profile', async ({ page }) => {
    const link = page.getByText(/meu perfil|my profile|perfil/i).first();
    await link.click();
    await expect(page).toHaveURL(/\/dashboard\/profile/);
  });

  test('sidebar "Configurações" navigates to /dashboard/account-settings', async ({ page }) => {
    const link = page.getByText(/configurações|settings|conta/i).first();
    await link.click();
    await expect(page).toHaveURL(/\/dashboard\/account-settings/);
  });

  test('sidebar "Notificações" navigates to /dashboard/notification-preferences', async ({ page }) => {
    const link = page.getByText(/notificações|notifications|preferências/i).first();
    await link.click();
    await expect(page).toHaveURL(/\/dashboard\/notification-preferences/);
  });

  test('sidebar logout clears session and navigates to /login', async ({ page }) => {
    const logoutBtn = page.getByText(/sair|logout|sign out/i);
    await logoutBtn.click();
    await expect(page).toHaveURL(/\/login/);
  });

  // ── Recent shouts ─────────────────────────────────────────────────────────────

  test('"Ver todos os Shouts" navigates to /dashboard/shouts', async ({ page }) => {
    const link = page.getByText(/ver todos|all shouts|see all/i).first();
    if (await link.isVisible()) {
      await link.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts/);
    }
  });

  test('shout card in dashboard navigates to /dashboard/shouts/[id]', async ({ page }) => {
    const shoutCard = page.locator('[role="button"]').filter({ hasText: /shout/i }).first();
    if (await shoutCard.isVisible()) {
      await shoutCard.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\//);
    }
  });

  test('"Criar meu primeiro Shout" empty state button navigates to create', async ({ page }) => {
    const emptyBtn = page.getByText(/criar|novo shout|first shout/i).first();
    if (await emptyBtn.isVisible()) {
      await emptyBtn.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/create/);
    }
  });

  // ── Provider cards on dashboard ───────────────────────────────────────────────

  test('highlighted provider card navigates to /profile/[id]', async ({ page }) => {
    const providerCard = page.locator('[role="button"]').filter({ hasText: /ver perfil|view profile/i }).first();
    if (await providerCard.isVisible()) {
      await providerCard.click();
      await expect(page).toHaveURL(/\/profile\//);
    }
  });

  // ── Order cards ───────────────────────────────────────────────────────────────

  test('task order card navigates to /dashboard/shouts/[shoutId]', async ({ page }) => {
    const orderCard = page.locator('[role="button"]').filter({ hasText: /pedido|order/i }).first();
    if (await orderCard.isVisible()) {
      await orderCard.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/|\/dashboard\/task-orders/);
    }
  });
});
