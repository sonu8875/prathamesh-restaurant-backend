import mongoose from 'mongoose';

let usingMongo = false;

export async function connectDatabase() {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/hotel_qr_ordering';

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 2500,
    });
    usingMongo = true;
    console.log(`MongoDB connected: ${mongoose.connection.host}`);
    return true;
  } catch (err) {
    usingMongo = false;
    console.warn(
      `MongoDB unreachable at "${uri}" (${err.message}). Running with local JSON store fallback (server/data/db.json).`
    );
    return false;
  }
}

export function isMongoConnected() {
  return usingMongo && mongoose.connection.readyState === 1;
}
