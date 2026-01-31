const AWS = require("aws-sdk");

AWS.config.update({ region: "us-east-1" });

const dynamo = new AWS.DynamoDB.DocumentClient();

async function importMicroCredits() {
  const total = 1000; // Number of microcredits
  const relatedCreditId = "credit_002"; // Link to CarbonCredit

  for (let i = 1; i <= total; i++) {
    const item = {
      microId: `MC-${i.toString().padStart(3, "0")}`,
      status: "AVAILABLE",
      assignedTo: null,
      createdAt: new Date().toISOString(),
      relatedCreditId
    };

    await dynamo.put({
      TableName: "MicroCredits-dev",
      Item: item
    }).promise();
  }

  console.log(`Imported ${total} microcredits successfully`);
}

importMicroCredits();
