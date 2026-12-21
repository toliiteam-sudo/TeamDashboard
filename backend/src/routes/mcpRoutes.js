const express = require('express');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { authenticateMcpMiddleware } = require('../middleware/mcpAuth');
const { createToliiMcpServer } = require('../mcp/toliiMcpServer');

const router = express.Router();

router.use(authenticateMcpMiddleware);

async function handleMcpRequest(req, res, next) {
  const server = createToliiMcpServer(req.mcpContext);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    if (req.method === 'POST') {
      await transport.handleRequest(req, res, req.body);
    } else {
      await transport.handleRequest(req, res);
    }
  } catch (err) {
    if (!res.headersSent) {
      return next(err);
    }
    return undefined;
  }
}

router.post('/', handleMcpRequest);
router.get('/', handleMcpRequest);
router.delete('/', handleMcpRequest);

module.exports = router;
