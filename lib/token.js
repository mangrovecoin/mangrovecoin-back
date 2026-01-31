const { ethers } = require("ethers");
const path = require("path");
const AWS = require("aws-sdk");

/* ---------- MODE ---------- */
const SIMULATION = process.env.SIMULATION_MODE === "true";
const NETWORK = process.env.NETWORK || "sepolia";
const STAGE = process.env.STAGE || "dev";

/* ---------- SINGLETON ---------- */
let provider;
let wallet;
let contract;
let cachedSecrets;

/* ---------- HELPERS ---------- */
async function getSecrets() {
  if (SIMULATION) return {}; // Simulation skips secrets
  if (cachedSecrets) return cachedSecrets;

  const client = new AWS.SecretsManager();
  const secret = await client
    .getSecretValue({ SecretId: `mangrovecoin/${STAGE}` })
    .promise();

  cachedSecrets = JSON.parse(secret.SecretString);
  return cachedSecrets;
}

async function getContract() {
  if (SIMULATION) return null;

  const secrets = await getSecrets();
  const RPC_URL = NETWORK === "mainnet" ? secrets.BASE_RPC_URL : secrets.BASE_SEPOLIA_RPC_URL;
  const PRIVATE_KEY = secrets.ADMIN_PRIVATE_KEY;
  const TOKEN_ADDRESS = secrets.MANG_TOKEN_ADDRESS;

  if (!RPC_URL || !PRIVATE_KEY || !TOKEN_ADDRESS) {
    throw new Error("Blockchain secrets missing from Secrets Manager");
  }

  if (!provider) provider = new ethers.JsonRpcProvider(RPC_URL);
  if (!wallet) wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  if (!contract) contract = new ethers.Contract(TOKEN_ADDRESS, require(path.join(__dirname, "../abi/MangroveToken.json")), wallet);

  return contract;
}

/* ---------- ACTIONS ---------- */

/**
 * Mint MANG tokens for a verified environmental action
 * Supports both simulation and live Sepolia/mainnet
 */
async function mintForAction({
  to,
  mangrovesPlanted = 0,
  forestTreesPlanted = 0,
  reason = "",
  proofId,
}) {
  if (!to) throw new Error("Recipient wallet required");
  if (!proofId) throw new Error("proofId required");

  if (SIMULATION) {
    const simulatedReward =
      Math.min(
        Math.floor(mangrovesPlanted / 10) +
          Math.floor(forestTreesPlanted / 40),
        50
      );

    console.log("[SIMULATION] mintForAction", {
      to,
      mangrovesPlanted,
      forestTreesPlanted,
      simulatedReward,
      proofId,
    });

    return { simulation: true, amountMinted: simulatedReward };
  }

  const token = await getContract();

  if (!token.mintForAction) {
    throw new Error("Contract does not have mintForAction method");
  }

  const tx = await token.mintForAction(
    to,
    mangrovesPlanted,
    forestTreesPlanted,
    reason,
    proofId
  );

  const receipt = await tx.wait();
  console.log(`[LIVE] Minted tokens to ${to}, txHash: ${receipt.transactionHash}`);

  return receipt;
}

module.exports = {
  mintForAction,
};
