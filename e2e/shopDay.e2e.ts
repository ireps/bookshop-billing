import { expect, test, type Page } from '@playwright/test'

const nav = (page: Page, name: string) => page.getByRole('complementary', { name: 'Primary navigation' }).getByRole('button', { name, exact: true })
const toast = (page: Page) => page.locator('.toast-region')
/** Labels wrap their <select>, so the label's name includes the option text; match on how the label starts. */
const choose = (page: Page, label: string, option: string) =>
  page.locator('label').filter({ hasText: new RegExp(`^${label}`) }).locator('select').first().selectOption({ label: option })

/** Fair, creator, book and supply set up through Partners, then 5 copies received. */
async function setUpShop(page: Page) {
  await page.goto('./#/partners')
  await page.getByLabel('Name').fill('Book Fair')
  await page.getByRole('button', { name: 'Save fair' }).click()
  await expect(toast(page)).toContainText('Fair saved.')

  await page.getByRole('main').getByRole('button', { name: 'Partners', exact: true }).click()
  await page.getByLabel('Name').fill('Asha Artist')
  await page.getByRole('button', { name: 'Save partner' }).click()
  await expect(toast(page)).toContainText('Partner saved.')

  await page.getByRole('button', { name: 'Books', exact: true }).click()
  await page.getByLabel('Title').fill('Moon Comics')
  await choose(page, 'Creator', 'Asha Artist')
  await page.getByRole('button', { name: 'Save book' }).click()
  await expect(toast(page)).toContainText('Book saved.')

  await page.getByRole('button', { name: 'Prices', exact: true }).click()
  await choose(page, 'Book', 'Moon Comics')
  await choose(page, 'Supplier', 'Asha Artist')
  await page.getByLabel('MRP in rupees per copy').fill('200')
  await page.getByRole('button', { name: 'Save price' }).click()
  await expect(toast(page)).toContainText('Price saved.')

  await nav(page, 'Inventory').click()
  await choose(page, 'Fair', 'Book Fair')
  await page.getByLabel('Search book or artist').fill('moon')
  await page.getByLabel('Quantity received of Moon Comics from Asha Artist').fill('5')
  await page.getByRole('button', { name: 'Save received books (5)' }).click()
  await expect(toast(page)).toContainText('Stock receipt saved: 5 copies.')
}

async function sellOne(page: Page, billNumber: number) {
  await nav(page, 'Sales').click()
  await page.getByLabel('Search book or artist').fill('moon')
  await page.getByRole('button', { name: /Moon Comics/ }).click()
  await page.getByRole('button', { name: /View cart/ }).click()
  await page.getByRole('button', { name: 'Continue to checkout' }).click()
  await page.getByLabel('Cash received (₹)').fill('200')
  await expect(page.getByText('Change due ₹20.00')).toBeVisible()
  await page.getByRole('button', { name: 'Save & next bill' }).click()
  await expect(toast(page)).toContainText(`Bill ${billNumber} saved. Next: bill A · ${billNumber + 1}.`)
}

test('a day at the fair: sale, void, daily cash check and fair close', async ({ page }) => {
  await setUpShop(page)
  await sellOne(page, 1)
  await sellOne(page, 2)

  // Void the first bill from the Recent bills list.
  const firstBill = page.locator('.bill-row', { hasText: 'A · 1' }).first()
  await firstBill.getByRole('button', { name: /^More actions for bill A · 1$/ }).click()
  await firstBill.getByRole('button', { name: 'Void', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Duplicate entry').check()
  await page.getByRole('dialog').getByRole('button', { name: 'Void bill' }).click()
  await expect(toast(page)).toContainText('Bill voided: A · 1.')

  // Daily cash check: one bill of ₹180 in cash stands.
  await nav(page, 'Finance').click()
  await choose(page, 'Active fair', 'Book Fair')
  await page.getByRole('button', { name: 'Settlements', exact: true }).click()
  await page.getByLabel('Opening float (₹)').fill('0')
  await page.getByLabel('Physical closing cash (₹)').fill('180')
  await page.getByRole('button', { name: 'Calculate and close day' }).click()
  await expect(page.getByText('Expected ₹180.00 · Difference ₹0.00')).toBeVisible()

  // Close the fair: 4 copies left, all returned to the partner.
  await page.getByRole('button', { name: 'Fair close', exact: true }).click()
  await page.getByLabel('Closing reason').fill('Fair over')
  const row = page.locator('.close-row', { hasText: 'Moon Comics' })
  await expect(row).toContainText('calculated 4')
  await row.getByLabel('Carry forward').fill('0')
  await row.getByLabel('Returned').fill('4')
  await page.getByRole('button', { name: 'Post fair close' }).click()
  await expect(toast(page)).toContainText('Fair closed. Its stock was classified and it can no longer take sales.')

  // A closed fair cannot take sales any more.
  await nav(page, 'Sales').click()
  await expect(page.getByLabel('Fair').locator('option', { hasText: 'Book Fair' })).toHaveCount(0)
})

test('returning one book from a bill gives the stock back', async ({ page }) => {
  await setUpShop(page)
  await sellOne(page, 1)
  await nav(page, 'Bills').click()
  await page.getByRole('button', { name: 'Details for bill A · 1' }).click()
  const detail = page.getByRole('region', { name: 'Bill A · 1' })
  await detail.getByRole('button', { name: 'Return books' }).click()
  await detail.getByLabel('Return quantity of Moon Comics').fill('1')
  await detail.getByLabel('Reason for return').fill('Torn cover')
  await detail.getByRole('button', { name: 'Save return' }).click()
  await expect(toast(page)).toContainText('Return saved: refund ₹180.00 in cash.')

  await nav(page, 'Home').click()
  await expect(page.getByRole('article', { name: 'Book Fair today' })).toContainText('0 books sold today')
})

test('deleting a return and then its bill erases them completely', async ({ page }) => {
  await setUpShop(page)
  await sellOne(page, 1)
  await nav(page, 'Bills').click()
  await page.getByRole('button', { name: 'Details for bill A · 1' }).click()
  const detail = page.getByRole('region', { name: 'Bill A · 1' })
  await detail.getByRole('button', { name: 'Return books' }).click()
  await detail.getByLabel('Return quantity of Moon Comics').fill('1')
  await detail.getByLabel('Reason for return').fill('Torn cover')
  await detail.getByRole('button', { name: 'Save return' }).click()
  await expect(toast(page)).toContainText('Return saved')

  await detail.getByRole('button', { name: /^Delete return from / }).click()
  const returnDialog = page.getByRole('dialog', { name: /^Delete Return from bill A · 1/ })
  await returnDialog.getByRole('button', { name: 'Delete for good' }).click()
  await expect(toast(page)).toContainText('was deleted.')
  await nav(page, 'Home').click()
  await expect(page.getByRole('article', { name: 'Book Fair today' })).toContainText('1 book sold today')

  await nav(page, 'Bills').click()
  await page.getByRole('button', { name: 'Details for bill A · 1' }).click()
  await page.getByRole('button', { name: 'Delete bill A · 1' }).click()
  const billDialog = page.getByRole('dialog', { name: /^Delete Bill A · 1/ })
  await expect(billDialog).toContainText('This cannot be undone.')
  await billDialog.getByRole('button', { name: 'Delete for good' }).click()
  await expect(toast(page)).toContainText('was deleted.')
  await expect(page.getByRole('button', { name: 'Details for bill A · 1' })).toHaveCount(0)
  await nav(page, 'Home').click()
  await expect(page.getByRole('article', { name: 'Book Fair today' })).toContainText('0 bills today')
})
