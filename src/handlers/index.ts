// Central message-handling exports. The implementation lives in the connection
// module because it is tightly coupled to the live Baileys socket.
export { handleMessage, getMessageText } from '../connection';
