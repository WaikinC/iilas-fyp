import type {CompletionOutcome} from './completionWorkflow.js';
import type {PreparedIntegrity} from './integrityRegistrationClient.js';
import type {createCompletionClient} from './completionClient.js';

export function checkConfirmedRegistration(
  result:CompletionOutcome|PreparedIntegrity,
  source:Pick<PreparedIntegrity,'kind'|'recordId'>,
  checks:Pick<ReturnType<typeof createCompletionClient>,'pending'|'retry'|'start'>,
  onChecking:()=>void,
  isCurrent:()=>boolean,
):Promise<CompletionOutcome|PreparedIntegrity>;

