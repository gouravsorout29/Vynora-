import fs from 'fs';
import path from 'path';
import { DATA_DIR } from './db/sql.js';

export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
