import { apiRequest } from '@/lib/api-client';
import { toQueryString } from '@/lib/query-string';

const accountPath = (accountId) => `/money-accounts/${encodeURIComponent(accountId)}`;

/** The shop's money accounts (cash, bank, wallet), their ledgers, money in and moves. */
export const moneyAccountService = {
  /** Active accounts, or every account with `status: 'all'`. */
  list: ({ status } = {}, { signal } = {}) =>
    apiRequest(`/money-accounts${toQueryString({ status })}`, { signal }),

  create: ({ name, type, bankName, accountTitle, accountNumber, openingBalance }) =>
    apiRequest('/money-accounts', {
      method: 'POST',
      body: { name, type, bankName, accountTitle, accountNumber, openingBalance },
    }),

  /** `changes` is any of `{ name, bankName, accountTitle, accountNumber, isActive }`. */
  update: (accountId, changes) =>
    apiRequest(accountPath(accountId), { method: 'PATCH', body: changes }),

  getLedger: (accountId, { dateFrom, dateTo, page } = {}, { signal } = {}) =>
    apiRequest(`${accountPath(accountId)}/entries${toQueryString({ dateFrom, dateTo, page })}`, {
      signal,
    }),

  /** `clientRequestId` makes a retried request return the same entry. */
  addMoneyIn: (accountId, { clientRequestId, amount, occurredAt, note, attachmentIds }) =>
    apiRequest(`${accountPath(accountId)}/money-in`, {
      method: 'POST',
      body: { clientRequestId, amount, occurredAt, note, attachmentIds },
    }),

  transfer: ({ clientRequestId, fromAccountId, toAccountId, amount, occurredAt, note }) =>
    apiRequest('/money-accounts/transfers', {
      method: 'POST',
      body: { clientRequestId, fromAccountId, toAccountId, amount, occurredAt, note },
    }),

  voidEntry: (entryId, reason) =>
    apiRequest(`/money-accounts/entries/${encodeURIComponent(entryId)}/void`, {
      method: 'POST',
      body: { reason },
    }),
};
