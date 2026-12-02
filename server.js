import express from 'express';
import {fileURLToPath} from 'node:url';
import app from './cloud-functions/express/[[default]].js';
const server=express();server.use('/express',app);server.use(express.static(fileURLToPath(new URL('./public/',import.meta.url))));server.listen(Number(process.env.PORT)||3000);
