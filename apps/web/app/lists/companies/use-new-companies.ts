import { useListRequest } from '../builder/use-new-list.ts';
import type { NewListRequest } from '../builder/use-new-list.ts';
import { formatCompanies } from './describe-companies.ts';
import type { CompanyBuilder } from './use-company-builder.ts';

export function useNewCompanies(builder: CompanyBuilder): NewListRequest {
  const { amount, facts, form, name, problems, query } = builder;
  const { into } = facts;
  const { isSending, problem, requestId, submit } = useListRequest(into, 'companies');
  const addLabel = `Add ${amount === null ? 'companies' : formatCompanies(amount)}`;
  const sendingLabel = into === null ? 'Creating list' : 'Adding companies';

  function send() {
    if (query === null || problems.name !== undefined || problems.amount !== undefined) {
      builder.showProblems();
      return;
    }
    const { leaveOutDoNotContact, leaveOutKnown } = form;
    submit({
      source: 'technology',
      requestId,
      name,
      query,
      leaveOutKnown,
      leaveOutDoNotContact,
      companyCount: amount,
    });
  }

  const idleLabel = into === null ? 'Create list' : addLabel;
  return {
    addLabel,
    isSending,
    label: isSending ? sendingLabel : idleLabel,
    problem,
    send,
    sendingLabel,
  };
}
