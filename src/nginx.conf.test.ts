/// <reference types="node" />

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const defaultNginxConfigPath = resolve(dirname(fileURLToPath(import.meta.url)), '../nginx.conf')

function readProductImageLocation() {
  const nginxConfig = readFileSync(process.env.NGINX_CONF_PATH ?? defaultNginxConfigPath, 'utf8')
  const locationMatch = nginxConfig.match(
    /(^\s*location \^~ \/minio\/product-images\/ \{[\s\S]*?^\s*\})/m
  )

  if (!locationMatch) {
    throw new Error('Could not find the product image location in nginx.conf')
  }

  return locationMatch[1]
}

describe('product image nginx cache policy', () => {
  test('sets a short cache TTL without weakening the location contract', () => {
    const location = readProductImageLocation()

    expect(location).toMatch(/^\s*expires 5m;$/m)
    expect(location).toContain('proxy_hide_header Cache-Control;')
    // An add_header here would stop the server-level security headers from being inherited.
    expect(location).not.toMatch(/^\s*add_header\b/m)

    const maxAges = [...location.matchAll(/max-age\s*=\s*(\d+)/gi)].map((match) => Number(match[1]))
    expect(maxAges.every((maxAge) => maxAge <= 300)).toBe(true)
    expect(location).not.toMatch(/immutable/i)

    expect(location).toMatch(/^\s*location \^~ \/minio\/product-images\/ \{$/m)
    expect(location).toContain(
      'proxy_pass http://minio.shopping-cart-data.svc.cluster.local:9000/product-images/;'
    )
  })
})

describe('product catalog proxy', () => {
  const nginxConfig = readFileSync(process.env.NGINX_CONF_PATH ?? defaultNginxConfigPath, 'utf8')
  const locations = [...nginxConfig.matchAll(/^ {4}location ([^{]+) \{\n([\s\S]*?)^ {4}\}/gm)]

  test('forwards only reads to the product catalog', () => {
    const toCatalog = locations.filter(([, , body]) => body.includes('http://product-catalog.'))

    expect(toCatalog.map(([, path]) => path)).toEqual(['/api/products'])
    expect(toCatalog[0][2]).toMatch(/^\s*limit_except GET \{\s*deny all;\s*\}/)
  })

  test('leaves the cart and order paths open for writes', () => {
    for (const path of ['/api/orders', '/api/cart']) {
      const location = locations.find(([, name]) => name === path)

      expect(location?.[2]).toContain('proxy_pass')
      expect(location?.[2]).not.toContain('limit_except')
    }
  })
})
