
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const {
  getFirestore,
  FieldValue,
  Timestamp
} = require("firebase-admin/firestore");

initializeApp();

const db = getFirestore();
const auth = getAuth();

const plans = {
  "gemalot-plus-3": { name: "Gemalot Pro Plus", usd: 60, days: 90, messages: 25 },
  "gemalot-plus-6": { name: "Gemalot Pro Plus", usd: 120, days: 180, messages: 25 },
  "gemalot-plus-9": { name: "Gemalot Pro Plus", usd: 180, days: 270, messages: 25 },
  "gemalot-plus-12": { name: "Gemalot Pro Plus", usd: 200, days: 365, messages: 25 },

  "gemalot-gold-1": { name: "Gemalot Pro Gold", usd: 30, days: 30, messages: 35 },
  "gemalot-gold-2": { name: "Gemalot Pro Gold", usd: 60, days: 60, messages: 35 },
  "gemalot-gold-3": { name: "Gemalot Pro Gold", usd: 90, days: 90, messages: 35 },
  "gemalot-gold-4": { name: "Gemalot Pro Gold", usd: 120, days: 120, messages: 35 },
  "gemalot-gold-5": { name: "Gemalot Pro Gold", usd: 150, days: 150, messages: 35 },
  "gemalot-gold-6": { name: "Gemalot Pro Gold", usd: 180, days: 180, messages: 35 },
  "gemalot-gold-7": { name: "Gemalot Pro Gold", usd: 210, days: 210, messages: 35 },
  "gemalot-gold-8": { name: "Gemalot Pro Gold", usd: 240, days: 240, messages: 35 },
  "gemalot-gold-9": { name: "Gemalot Pro Gold", usd: 270, days: 270, messages: 35 },
  "gemalot-gold-10": { name: "Gemalot Pro Gold", usd: 300, days: 300, messages: 35 },
  "gemalot-gold-11": { name: "Gemalot Pro Gold", usd: 330, days: 330, messages: 35 },
  "gemalot-gold-12": { name: "Gemalot Pro Gold", usd: 360, days: 365, messages: 35 },

  "gemalot-extra-1w": { name: "Gemalot Pro Extra", usd: 30, days: 7, messages: 75 },
  "gemalot-extra-3w": { name: "Gemalot Pro Extra", usd: 60, days: 21, messages: 75 },
  "gemalot-extra-1m": { name: "Gemalot Pro Extra", usd: 90, days: 30, messages: 75 },
  "gemalot-extra-5m": { name: "Gemalot Pro Extra", usd: 240, days: 150, messages: 75 },
  "gemalot-extra-10m": { name: "Gemalot Pro Extra", usd: 480, days: 300, messages: 75 },
  "gemalot-extra-12m": { name: "Gemalot Pro Extra", usd: 520, days: 365, messages: 75 }
};

// إنشاء حساب جديد برقم متسلسل
exports.createAccount = onCall(async (request) => {
  const name = String(request.data.name || "").trim();
  const password = String(request.data.password || "");

  if (name.length < 2 || password.length < 8) {
    throw new HttpsError("invalid-argument", "تحقق من الاسم وكلمة المرور (8 أحرف على الأقل).");
  }

  const counterRef = db.doc("system/accountCounter");

  const accountNumber = await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    const next = (snap.exists ? snap.data().last : 0) + 1;
    tx.set(counterRef, { last: next }, { merge: true });
    return String(next).padStart(2, "0");
  });

  const email = `credit${accountNumber}@alislamiah-credit.invalid`;

  let user;
  try {
    user = await auth.createUser({
      email,
      password,
      displayName: name
    });
  } catch (error) {
    throw new HttpsError("internal", "تعذر إنشاء الحساب.");
  }

  try {
    await db.doc(`accounts/${user.uid}`).set({
      accountNumber,
      name,
      currency: "USD",
      balance: 0,
      createdAt: FieldValue.serverTimestamp()
    });

    await db.doc(`accountNumbers/${accountNumber}`).set({
      uid: user.uid
    });
  } catch (error) {
    await auth.deleteUser(user.uid);
    throw new HttpsError("internal", "تعذر حفظ الحساب.");
  }

  return { accountNumber };
});

// معلومات المحفظة
exports.getWallet = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
  }

  const snap = await db.doc(`accounts/${request.auth.uid}`).get();

  if (!snap.exists) {
    throw new HttpsError("not-found", "الحساب غير موجود.");
  }

  return snap.data();
});

// سجل العمليات
exports.getTransactions = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
  }

  const snap = await db.collection(`accounts/${request.auth.uid}/transactions`)
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();

  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
});

// تنفيذ الاشتراك والخصم في معاملة واحدة
exports.purchaseSubscription = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "سجّل الدخول أولاً.");
  }

  const uid = request.auth.uid;
  const planId = String(request.data.planId || "");
  const plan = plans[planId];

  if (!plan) {
    throw new HttpsError("invalid-argument", "الباقة غير معروفة.");
  }

  const accountRef = db.doc(`accounts/${uid}`);
  const settingsRef = db.doc("system/settings");
  const subscriptionRef = db.doc(`accounts/${uid}/subscriptions/gemalot`);
  const operationId = String(request.data.operationId || "");

  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(operationId)) {
    throw new HttpsError("invalid-argument", "معرف العملية غير صالح.");
  }

  const transactionRef = db.doc(
    `accounts/${uid}/transactions/${operationId}`
  );

  return db.runTransaction(async (tx) => {
    const previous = await tx.get(transactionRef);

    if (previous.exists) {
      return { success: true, repeated: true };
    }

    const [accountSnap, settingsSnap, subscriptionSnap] =
      await Promise.all([
        tx.get(accountRef),
        tx.get(settingsRef),
        tx.get(subscriptionRef)
      ]);

    if (!accountSnap.exists) {
      throw new HttpsError("not-found", "المحفظة غير موجودة.");
    }

    const account = accountSnap.data();
    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    const currency = account.currency || "USD";
    const rates = settings.rates || {};
    const rate = currency === "USD" ? 1 : Number(rates[currency]);

    if (!Number.isFinite(rate) || rate <= 0) {
      throw new HttpsError("failed-precondition", "سعر صرف هذه العملة غير مضبوط.");
    }

    const amount = Number((plan.usd * rate).toFixed(2));
    const balance = Number(account.balance || 0);

    if (balance < amount) {
      throw new HttpsError(
        "failed-precondition",
        `رصيد غير كافٍ. المطلوب ${amount} ${currency}.`
      );
    }

    const now = Date.now();
    const old = subscriptionSnap.exists ? subscriptionSnap.data() : {};
    const oldEnd = old.expiresAt?.toMillis?.() || 0;
    const start = Math.max(now, oldEnd);
    const expiresAt = Timestamp.fromMillis(
      start + plan.days * 24 * 60 * 60 * 1000
    );

    tx.update(accountRef, {
      balance: Number((balance - amount).toFixed(2)),
      updatedAt: FieldValue.serverTimestamp()
    });

    tx.set(transactionRef, {
      type: "expense",
      title: plan.name,
      planId,
      amount,
      currency,
      originalUSD: plan.usd,
      exchangeRate: rate,
      createdAt: FieldValue.serverTimestamp()
    });

    tx.set(subscriptionRef, {
      planId,
      plan: plan.name,
      messages: plan.messages,
      status: "active",
      currency,
      paidAmount: amount,
      startsAt: Timestamp.fromMillis(start),
      expiresAt,
      updatedAt: FieldValue.serverTimestamp()
    });

    return {
      success: true,
      amount,
      currency,
      plan: plan.name,
      messages: plan.messages,
      expiresAt: expiresAt.toMillis()
    };
  });
});

// لوحة الإدارة: إضافة رصيد وتحديد العملة وسعر الصرف
exports.adminUpdateWallet = onCall(async (request) => {
  if (!request.auth || request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "غير مصرح.");
  }

  const accountNumber = String(request.data.accountNumber || "");
  const amount = Number(request.data.amount);
  const currency = String(request.data.currency || "USD");
  const mode = String(request.data.mode || "add");

  if (!/^\d{2,}$/.test(accountNumber) ||
      !Number.isFinite(amount) || amount < 0 ||
      !["add", "set"].includes(mode)) {
    throw new HttpsError("invalid-argument", "بيانات غير صحيحة.");
  }

  const numberSnap = await db.doc(`accountNumbers/${accountNumber}`).get();

  if (!numberSnap.exists) {
    throw new HttpsError("not-found", "رقم الحساب غير موجود.");
  }

  const accountRef = db.doc(`accounts/${numberSnap.data().uid}`);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(accountRef);
    if (!snap.exists) throw new HttpsError("not-found", "الحساب غير موجود.");

    const old = Number(snap.data().balance || 0);
    const newBalance = mode === "set" ? amount : old + amount;

    tx.update(accountRef, {
      balance: Number(newBalance.toFixed(2)),
      currency,
      updatedAt: FieldValue.serverTimestamp()
    });

    tx.set(accountRef.collection("transactions").doc(), {
      type: "income",
      title: mode === "set" ? "تعديل الرصيد" : "تعبئة المحفظة",
      amount: mode === "set" ? newBalance - old : amount,
      currency,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return { success: true };
});

// تحديث أسعار الصرف
exports.adminUpdateRates = onCall(async (request) => {
  if (!request.auth || request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "غير مصرح.");
  }

  const rates = request.data.rates || {};
  const clean = {};

  for (const [currency, value] of Object.entries(rates)) {
    const rate = Number(value);
    if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(rate) || rate <= 0) {
      throw new HttpsError("invalid-argument", "سعر صرف غير صالح.");
    }
    clean[currency] = rate;
  }

  await db.doc("system/settings").set({
    rates: clean,
    rateUpdatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return { success: true };
});
