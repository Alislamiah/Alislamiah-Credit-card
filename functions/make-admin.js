
const admin = require("firebase-admin");
const serviceAccount = require("./service-account.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

// ضع UID حسابك الذي أنشأته في Firebase Authentication
const YOUR_UID = "PUT_YOUR_FIREBASE_UID_HERE";

admin.auth().setCustomUserClaims(YOUR_UID, {
  admin: true
}).then(() => {
  console.log("Admin permission granted");
}).catch(console.error);
