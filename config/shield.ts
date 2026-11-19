import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/shield'
import env from '#start/env'
import { LOCAL_FILES_PATTERN } from '#services/local_files'

/**
 * Origem do bucket de mídia, para as URLs assinadas (docs/engenharia/aws.md).
 * Sem S3_BUCKET, a mídia sai do próprio app e basta `'self'`.
 */
export function mediaOrigins(bucket?: string, region?: string): string[] {
  if (!bucket || !region) return []
  return [`https://${bucket}.s3.${region}.amazonaws.com`]
}

const MEDIA = mediaOrigins(env.get('S3_BUCKET'), env.get('S3_REGION'))

/*
 * Só em desenvolvimento: a página de erro detalhada (Youch) tem script e
 * estilo inline marcados com o nonce do pedido. Produção e testes não têm.
 */
const DEV_NONCE = app.inDev ? ['@nonce'] : []

/**
 * Security configuration using Shield.
 * Provides protection against common web vulnerabilities like CSRF,
 * XSS, clickjacking, and other security threats.
 */
const shieldConfig = defineConfig({
  /**
   * Configure CSP policies for your app. Refer documentation
   * to learn more
   */
  csp: {
    /*
     * C7 em docs/threat-model.md. Sem script nem estilo inline nas views: tudo
     * vem de arquivos em public/. A mídia vem do bucket por URL assinada.
     */
    enabled: true,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", ...DEV_NONCE],
      styleSrc: ["'self'", ...DEV_NONCE],
      imgSrc: ["'self'", 'https://*.googleusercontent.com'],
      mediaSrc: ["'self'", ...MEDIA],
      connectSrc: ["'self'", ...MEDIA],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
    reportOnly: false,
  },

  /**
   * Configure CSRF protection options. Refer documentation
   * to learn more
   */
  csrf: {
    /**
     * Enable CSRF protection.
     * Protects against Cross-Site Request Forgery attacks.
     */
    enabled: true,

    /**
     * Routes that should be excluded from CSRF protection.
     * Useful for webhooks or API endpoints that use other auth methods.
     *
     * Só o PUT local da ADR 0010, que fora da produção faz o papel do S3: a
     * URL assinada é a autorização, como no S3. Em produção a rota não existe.
     */
    exceptRoutes: [LOCAL_FILES_PATTERN],

    /**
     * Enable XSRF-TOKEN cookie for JavaScript frameworks.
     * When enabled, the CSRF token is available to client-side code.
     */
    enableXsrfCookie: false,

    /**
     * HTTP methods that require CSRF token validation.
     * GET, HEAD, and OPTIONS are safe methods and don't need protection.
     */
    methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  },

  /**
   * Control how your website should be embedded inside
   * iFrames
   */
  xFrame: {
    /**
     * Enable X-Frame-Options header.
     * Helps prevent clickjacking attacks.
     */
    enabled: true,

    /**
     * Frame embedding policy.
     * It can block all framing with 'DENY' or allow same-origin framing
     * with 'SAMEORIGIN'.
     */
    action: 'DENY',
  },

  /**
   * Force browser to always use HTTPS
   */
  hsts: {
    /**
     * Enable HTTP Strict Transport Security.
     * Tells browsers to always use HTTPS for this site.
     */
    enabled: true,

    /**
     * How long browsers should remember to use HTTPS.
     * After this period, browsers may try HTTP again.
     */
    maxAge: '180 days',
  },

  /**
   * Disable browsers from sniffing the content type of a
   * response and always rely on the "content-type" header.
   */
  contentTypeSniffing: {
    /**
     * Enable X-Content-Type-Options: nosniff header.
     * Prevents MIME type sniffing which can lead to security vulnerabilities.
     */
    enabled: true,
  },
})

export default shieldConfig
