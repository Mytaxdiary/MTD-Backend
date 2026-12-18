import { Client } from '../entities/client.entity';

/** Returned by POST /clients — client is always saved; invitation may fail, defer, or link. */
export interface CreateClientResult {
  client: Client;
  invitationSent: boolean;
  /** Set when invitationSent is false — user-facing message only. */
  warning?: string;
  /** True when the agent chose to save without sending an HMRC invitation. */
  invitationDeferred?: boolean;
  /** True when an existing HMRC agent–client relationship was found and linked (no new invite). */
  relationshipLinked?: boolean;
}
