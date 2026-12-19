export {
  registerAgentOnMonad,
  readOnchainAgent,
  profileFromRegistration,
  adoptRegistration,
} from "./register.js";
export {
  loadProfiles,
  saveProfiles,
  upsertProfile,
  getProfile,
  appendHistory,
  exportUiBundle,
  profilesPath,
} from "./store.js";
export {
  buildAgentCard,
  agentUriFromCard,
  DEFAULT_CAPABILITIES,
  DEFAULT_NAMES,
} from "./types.js";
export type {
  AgentCard,
  AgentProfile,
  AgentCapability,
  HistoryRef,
  ProfilesFile,
} from "./types.js";
export {
  MONAD_TESTNET_IDENTITY_REGISTRY,
  MONAD_TESTNET_REPUTATION_REGISTRY,
  AGENT_REGISTRY_CAIP10,
  SCAN8004_AGENT_URL,
  EXPLORER_TX_URL,
  EXPLORER_ADDRESS_URL,
} from "./constants.js";
export { syncUsdcHistory, recordTransferHistory } from "./history.js";
