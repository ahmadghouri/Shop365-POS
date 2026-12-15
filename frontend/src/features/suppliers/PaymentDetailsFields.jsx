import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/form/FormField';
import { AccountSelect } from '@/features/money-accounts/AccountSelect';
import { bankAccountLabel } from './payment-details';

/**
 * The account a supplier payment comes from, who was paid (one click fills in a saved bank
 * account of the supplier) and a reference. `details` and `onChange` come from `usePaymentDetails`.
 */
export function PaymentDetailsFields({ details, onChange, errors = {}, bankAccounts = [] }) {
  return (
    <>
      <FormField label="From account" error={errors.accountId}>
        <AccountSelect
          className="w-full"
          value={details.accountId}
          onChange={(accountId) => onChange({ accountId })}
        />
      </FormField>
      <FormField
        label="Paid to (optional)"
        error={errors.paidTo}
        hint="Their bank account, or who took the cash."
      >
        <Input
          autoComplete="off"
          maxLength={200}
          placeholder="Handed to Rashid in cash"
          value={details.paidTo}
          onChange={(event) => onChange({ paidTo: event.target.value })}
        />
      </FormField>
      {bankAccounts.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Their saved accounts">
          {bankAccounts.map((account, index) => {
            const label = bankAccountLabel(account);
            return (
              <Button
                key={index}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto whitespace-normal"
                onClick={() => onChange({ paidTo: label })}
              >
                {label}
              </Button>
            );
          })}
        </div>
      )}
      <FormField
        label="Reference (optional)"
        error={errors.reference}
        hint="Transaction id or cheque number."
      >
        <Input
          autoComplete="off"
          maxLength={100}
          value={details.reference}
          onChange={(event) => onChange({ reference: event.target.value })}
        />
      </FormField>
    </>
  );
}
