import { p0Store } from '../../src/p0-store.js'
process.send({ready:true})
process.on('message',async message=>{const result=await p0Store({root:message.root,python:message.python}).request(message.action,message.input);process.send({result});process.disconnect()})
