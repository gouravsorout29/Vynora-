// NoSQL database - document data: comments and direct messages.
//
// By default this uses NeDB (an embedded, MongoDB-style document store that
// needs no server). Set MONGO_URL in your environment to use a real MongoDB
// instead - the same small collection API is implemented for both.
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { DATA_DIR } from './sql.js';

let makeCollection;
export let nosqlBackend;

if (process.env.MONGO_URL) {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(process.env.MONGO_URL);
  await client.connect();
  const mdb = client.db(process.env.MONGO_DB || 'vynora');
  nosqlBackend = 'MongoDB';

  makeCollection = (name) => {
    const col = mdb.collection(name);
    return {
      async insert(doc) {
        const full = { id: randomUUID(), createdAt: new Date().toISOString(), ...doc };
        await col.insertOne({ ...full });
        return full;
      },
      async find(query = {}, { sort, limit } = {}) {
        let cursor = col.find(query, { projection: { _id: 0 } });
        if (sort) cursor = cursor.sort(sort);
        if (limit) cursor = cursor.limit(limit);
        return cursor.toArray();
      },
      async count(query = {}) {
        return col.countDocuments(query);
      },
      async update(query, set) {
        await col.updateMany(query, { $set: set });
      },
      async remove(query) {
        const res = await col.deleteMany(query);
        return res.deletedCount;
      },
    };
  };
} else {
  const { default: Datastore } = await import('@seald-io/nedb');
  const dir = path.join(DATA_DIR, 'nosql');
  fs.mkdirSync(dir, { recursive: true });
  nosqlBackend = 'NeDB (embedded document store)';

  const strip = ({ _id, ...rest }) => rest;

  makeCollection = (name) => {
    const ds = new Datastore({ filename: path.join(dir, `${name}.db`), autoload: true });
    return {
      async insert(doc) {
        const full = { id: randomUUID(), createdAt: new Date().toISOString(), ...doc };
        await ds.insertAsync({ ...full });
        return full;
      },
      async find(query = {}, { sort, limit } = {}) {
        let cursor = ds.findAsync(query);
        if (sort) cursor = cursor.sort(sort);
        if (limit) cursor = cursor.limit(limit);
        const docs = await cursor;
        return docs.map(strip);
      },
      async count(query = {}) {
        return ds.countAsync(query);
      },
      async update(query, set) {
        await ds.updateAsync(query, { $set: set }, { multi: true });
      },
      async remove(query) {
        return ds.removeAsync(query, { multi: true });
      },
    };
  };
}

// comments: { id, postId, userId, username, text, createdAt }
export const comments = makeCollection('comments');
// messages: { id, from, to, text, read, createdAt }  (from/to are user ids)
export const messages = makeCollection('messages');
