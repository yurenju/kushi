import { createMemoryVault } from "./memory-vault.ts";
import { describeVaultContract } from "./vault-contract.ts";

describeVaultContract(async (seed) => createMemoryVault(seed));
