import { X509Certificate } from 'node:crypto';
import { Router } from 'express';

/**
 * GET /ca.crt: the public CA certificate (DER), so Android offers to install it.
 * It serves the certificate bytes only. The CA key is not known to this router.
 */
export function createCaRouter(caCertPem: string): Router {
  const der = new X509Certificate(caCertPem).raw;
  const router = Router();
  router.get('/ca.crt', (_req, res) => {
    res.type('application/x-x509-ca-cert').set('Content-Disposition', 'attachment; filename="localmind-ca.crt"').send(der);
  });
  return router;
}
