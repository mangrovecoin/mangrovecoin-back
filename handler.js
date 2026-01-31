// handler.js
const AWS = require("aws-sdk");
const crypto = require("crypto");
const { mintForAction } = require("./lib/token"); // Secrets Manager–aware mint function

const dynamo = new AWS.DynamoDB.DocumentClient();

/* ---------------- HELPERS ---------------- */
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

const response = (statusCode, body) => ({
  statusCode,
  headers,
  body: JSON.stringify(body),
});

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

const parseBody = (event) => {
  try {
    return JSON.parse(event.body || "{}");
  } catch {
    return {};
  }
};

const requireWallet = (wallet) => {
  if (!wallet) throw new Error("wallet required");
};

/* ---------------- USER / ROLE ---------------- */
exports.getRole = async (event) => {
  try {
    const wallet = event.queryStringParameters?.wallet;
    requireWallet(wallet);

    const adminWallets = ["0x46448f1c1bd6ea6a860901746ed9dec4dad2e804"];

    const role = adminWallets.includes(wallet.toLowerCase()) ? "admin" : "user";

    return response(200, { role });
  } catch (err) {
    return response(400, { error: err.message });
  }
};

exports.getUser = async (event) => {
  try {
    const wallet = event.queryStringParameters?.wallet;
    requireWallet(wallet);

    const res = await dynamo.get({
      TableName: process.env.USERS,
      Key: { walletAddress: wallet },
    }).promise();

    if (!res.Item) {
      const user = {
        walletAddress: wallet,
        role: "user",
        kycStatus: "PENDING",
        createdAt: now(),
      };

      await dynamo.put({
        TableName: process.env.USERS,
        Item: user,
      }).promise();

      return response(200, user);
    }

    return response(200, res.Item);
  } catch (err) {
    return response(400, { error: err.message });
  }
};

/* ---------------- ACTIVITIES ---------------- */
exports.createActivity = async (event) => {
  try {
    const { wallet } = parseBody(event);
    requireWallet(wallet);

    const activity = {
      activityId: id(),
      wallet,
      status: "PENDING",
      rewardTokens: 10, // default reward tokens
      createdAt: now(),
    };

    await dynamo.put({
      TableName: process.env.ACTIVITIES,
      Item: activity,
    }).promise();

    return response(200, activity);
  } catch (err) {
    return response(400, { error: err.message });
  }
};

exports.getActivitiesByWallet = async (event) => {
  try {
    const wallet = event.queryStringParameters?.wallet;
    requireWallet(wallet);

    const res = await dynamo.query({
      TableName: process.env.ACTIVITIES,
      IndexName: "wallet-createdAt-index",
      KeyConditionExpression: "#w = :w",
      ExpressionAttributeNames: { "#w": "wallet" },
      ExpressionAttributeValues: { ":w": wallet },
      ScanIndexForward: false,
    }).promise();

    return response(200, res.Items || []);
  } catch {
    return response(200, []);
  }
};

exports.verifyActivity = async (event) => {
  try {
    const activityId = event.pathParameters.id;

    await dynamo.update({
      TableName: process.env.ACTIVITIES,
      Key: { activityId },
      UpdateExpression: "SET #s = :v",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":v": "VERIFIED" },
    }).promise();

    return response(200, { success: true });
  } catch (err) {
    return response(400, { error: err.message });
  }
};

/* ---------------- ADMIN: APPROVE + MINT ---------------- */
exports.approveActivity = async (event) => {
  try {
    const activityId = event.pathParameters.id;

    // ✅ Get activity
    const res = await dynamo.get({
      TableName: process.env.ACTIVITIES,
      Key: { activityId },
    }).promise();

    if (!res.Item) throw new Error("Activity not found");
    const activity = res.Item;

    // ✅ Update status to APPROVED
    await dynamo.update({
      TableName: process.env.ACTIVITIES,
      Key: { activityId },
      UpdateExpression: "SET #s = :v",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":v": "APPROVED" },
    }).promise();

    // 🔥 Mint tokens (simulation or Sepolia live) using Secrets Manager–aware function
    await mintForAction({
      to: activity.wallet,
      mangrovesPlanted: activity.mangrovesPlanted || 0,
      forestTreesPlanted: activity.forestTreesPlanted || 0,
      reason: activity.reason || "Approved activity",
      proofId: activity.activityId,
    });

    return response(200, { success: true });
  } catch (err) {
    console.error("Approve error:", err);
    return response(400, { error: err.message });
  }
};

/* ---------------- ADMIN: LIST PENDING ---------------- */
exports.listPendingActivities = async () => {
  try {
    const query = async (status) => {
      const res = await dynamo.query({
        TableName: process.env.ACTIVITIES,
        IndexName: "status-createdAt-index",
        KeyConditionExpression: "#s = :status",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: { ":status": status },
        ScanIndexForward: false,
      }).promise();

      return res.Items || [];
    };

    const pending = await query("PENDING");
    const verified = await query("VERIFIED");

    return response(200, [...verified, ...pending]);
  } catch (err) {
    console.error("Admin list error:", err);
    return response(500, { error: "Failed to load admin activities" });
  }
};

/* ---------------- EXCHANGE ---------------- */
exports.exchange = async (event) => {
  try {
    const { wallet, activityId } = parseBody(event);
    requireWallet(wallet);

    const res = await dynamo.get({
      TableName: process.env.ACTIVITIES,
      Key: { activityId },
    }).promise();

    const activity = res.Item;
    if (!activity || activity.wallet !== wallet)
      throw new Error("Invalid activity");
    if (activity.status !== "APPROVED")
      throw new Error("Activity not approved");

    // ✅ Mark activity as EXCHANGED
    await dynamo.update({
      TableName: process.env.ACTIVITIES,
      Key: { activityId },
      UpdateExpression: "SET #s = :v",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":v": "EXCHANGED" },
    }).promise();

    // ✅ Add microcredit entry
    const micro = {
      microId: id(),
      owner: wallet,
      sourceActivityId: activityId,
      status: "OWNED",
      createdAt: now(),
    };

    await dynamo.put({
      TableName: process.env.MICRO,
      Item: micro,
    }).promise();

    return response(200, micro);
  } catch (err) {
    return response(400, { error: err.message });
  }
};

/* ---------------- MICRO CREDITS ---------------- */
exports.getMicrocreditsByWallet = async (event) => {
  try {
    const wallet = event.queryStringParameters?.wallet;
    requireWallet(wallet);

    const res = await dynamo.query({
      TableName: process.env.MICRO,
      IndexName: "owner-createdAt-index",
      KeyConditionExpression: "#o = :o",
      ExpressionAttributeNames: { "#o": "owner" },
      ExpressionAttributeValues: { ":o": wallet },
      ScanIndexForward: false,
    }).promise();

    return response(200, res.Items || []);
  } catch {
    return response(200, []);
  }
};
