import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { PUBLIC_API_CACHE_PATHS, WebStack } from '../lib/web-stack.js';

let assets: string;

before(() => {
  assets = mkdtempSync(path.join(tmpdir(), 'sia-web-assets-'));
  writeFileSync(path.join(assets, 'index.html'), '<!doctype html><title>SIA</title>');
});

after(() => rmSync(assets, { recursive: true, force: true }));

const synth = () => {
  const app = new App();
  const stack = new WebStack(app, 'WebTest', {
    environmentName: 'demo',
    frontendAssetPath: assets,
    apiOriginDomainName: 'abc123.execute-api.us-east-2.amazonaws.com',
  });
  return Template.fromStack(stack);
};

describe('WebStack CloudFront', () => {
  it('acepta el dominio del piloto en la ruta de identidad sin aceptar orígenes cruzados', () => {
    const domainName = 'siaadmisionunsch.online';
    const distributionDomainName = 'd2253et4imncjo.cloudfront.net';
    const template = Template.fromStack(new WebStack(new App(), 'PilotDomain', {
      environmentName: 'pilot',
      frontendAssetPath: assets,
      domainName,
      certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/test',
    }));
    const [distribution] = Object.values(template.findResources('AWS::CloudFront::Distribution'));
    const [cloudFrontFunction] = Object.values(template.findResources('AWS::CloudFront::Function'));
    assert(distribution);
    assert(cloudFrontFunction);
    const config = distribution.Properties.DistributionConfig;
    const behaviors = config.CacheBehaviors as { PathPattern: string; FunctionAssociations?: unknown }[];
    const uri = '/api/v1/identity/preview';
    const identityIndex = behaviors.findIndex((behavior) => behavior.PathPattern === uri);
    const apiIndex = behaviors.findIndex((behavior) => behavior.PathPattern === '/api/*');
    assert(identityIndex >= 0 && identityIndex < apiIndex);
    assert.deepEqual(behaviors[identityIndex]?.FunctionAssociations, config.DefaultCacheBehavior.FunctionAssociations);
    assert.equal(behaviors[apiIndex]?.FunctionAssociations, undefined);
    assert.deepEqual(config.Aliases, [domainName]);

    const handle = runInNewContext(`${cloudFrontFunction.Properties.FunctionCode}\nhandler`);
    const request = (host: string, origin?: string, path = uri) => handle({
      context: { distributionDomainName },
      request: { uri: path, method: 'POST', headers: { host: { value: host }, ...(origin && { origin: { value: origin } }) } },
    });
    const oldOrigin = `https://${distributionDomainName}`;
    const newOrigin = `https://${domainName}`;
    assert.equal(request(domainName, newOrigin).headers.origin.value, oldOrigin);
    assert.equal(request(distributionDomainName, oldOrigin).headers.origin.value, oldOrigin);
    assert.equal(request(domainName, oldOrigin).statusCode, 403);
    assert.equal(request(domainName, 'https://d1rbkzu153dwg3.cloudfront.net').statusCode, 403);
    assert.equal(request(domainName).statusCode, 403);
    assert.equal(request(domainName, newOrigin, '/api/v1/auth/login').headers.origin.value, newOrigin);
    assert.equal(request(domainName, undefined, '/inscripcion').uri, '/index.html');
    assert.equal(request(domainName, undefined, '/main.js').uri, '/main.js');
    assert(!JSON.stringify(synth().toJSON()).includes(uri));
  });

  it('aísla la capa del publicador y la retención de logs para el piloto', () => {
    const template = Template.fromStack(new WebStack(new App(), 'SiaUnsch-pilot-Web', {
      environmentName: 'pilot',
      frontendAssetPath: assets,
    }));
    template.hasResourceProperties('AWS::Lambda::LayerVersion', { LayerName: 'SiaUnsch-pilot-Web-AngularCli' });
    template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 });
  });
  it('mantiene S3 privado, cifrado y accesible únicamente mediante OAC', () => {
    const template = synth();
    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } }],
      },
      OwnershipControls: { Rules: [{ ObjectOwnership: 'BucketOwnerEnforced' }] },
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });

    const policies = template.findResources('AWS::S3::BucketPolicy');
    const serialized = JSON.stringify(policies);
    assert.match(serialized, /cloudfront\.amazonaws\.com/);
    assert.match(serialized, /AWS:SourceArn/);
    const policy = Object.values(policies)[0] as {
      Properties: { PolicyDocument: { Statement: { Effect: string; Principal: { AWS?: unknown } }[] } };
    };
    const publicAllows = policy.Properties.PolicyDocument.Statement.filter(
      (statement) => statement.Effect === 'Allow' && statement.Principal.AWS === '*',
    );
    assert.equal(publicAllows.length, 0);
  });

  it('separa el portal, la API privada y únicamente las lecturas públicas cacheables', () => {
    const template = synth();
    const resources = template.findResources('AWS::CloudFront::Distribution');
    const distribution = Object.values(resources)[0] as {
      Properties: {
        DistributionConfig: {
          CacheBehaviors: {
            PathPattern: string;
            AllowedMethods: string[];
            CachedMethods: string[];
            CachePolicyId: unknown;
          }[];
        };
      };
    };
    const behaviors = distribution.Properties.DistributionConfig.CacheBehaviors;
    const patterns = behaviors.map((behavior) => behavior.PathPattern);

    assert(patterns.includes('/api/*'));
    for (const publicPath of PUBLIC_API_CACHE_PATHS) assert(patterns.includes(publicPath));
    const publicApi = behaviors.find((behavior) => behavior.PathPattern === PUBLIC_API_CACHE_PATHS[0]);
    assert.deepEqual(publicApi?.AllowedMethods, ['GET', 'HEAD', 'OPTIONS']);
    assert.deepEqual(publicApi?.CachedMethods, ['GET', 'HEAD']);
    const privateApi = behaviors.find((behavior) => behavior.PathPattern === '/api/*');
    assert.deepEqual(privateApi?.AllowedMethods, ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE']);
    assert.equal(privateApi?.CachePolicyId, '4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
    assert.doesNotMatch(JSON.stringify(template.toJSON()), /CustomErrorResponses/);
  });

  it('fuerza HTTPS moderno, añade cabeceras y publica el build Angular', () => {
    const template = synth();
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        DefaultRootObject: 'index.html',
        Enabled: true,
        HttpVersion: 'http2and3',
        IPV6Enabled: true,
      },
    });
    template.resourceCountIs('AWS::CloudFront::ResponseHeadersPolicy', 2);
    template.resourceCountIs('AWS::CloudFront::Function', 1);
    template.hasResourceProperties('Custom::CDKBucketDeployment', { RetainOnDelete: false });
    template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 });
    template.resourceCountIs('Custom::S3AutoDeleteObjects', 0);

    const app = new App();
    const customDomain = new WebStack(app, 'CustomDomain', {
      environmentName: 'demo',
      frontendAssetPath: assets,
      domainName: 'admision.example.edu.pe',
      certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/test',
      apiOriginDomainName: 'abc123.execute-api.us-east-2.amazonaws.com',
    });
    Template.fromStack(customDomain).hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        Aliases: ['admision.example.edu.pe'],
        ViewerCertificate: {
          AcmCertificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/test',
          MinimumProtocolVersion: 'TLSv1.2_2021',
          SslSupportMethod: 'sni-only',
        },
      },
    });
  });

  it('envía los recursos de Swagger a la API antes de evaluar extensiones de Angular', () => {
    const template = synth();
    const [distribution] = Object.values(template.findResources('AWS::CloudFront::Distribution'));
    assert(distribution);
    const config = distribution.Properties.DistributionConfig;
    const behaviors = config.CacheBehaviors as { PathPattern: string; TargetOriginId: string }[];
    const patterns = behaviors.map((behavior) => behavior.PathPattern);
    const docsIndex = patterns.indexOf('/api/docs/*');
    const apiIndex = patterns.indexOf('/api/*');
    assert(docsIndex >= 0 && apiIndex > docsIndex);
    for (const pattern of ['*.js', '*.css']) {
      const staticIndex = patterns.indexOf(pattern);
      assert(staticIndex > docsIndex);
      assert.equal(behaviors[staticIndex]?.TargetOriginId, config.DefaultCacheBehavior.TargetOriginId);
    }
    const docs = config.CacheBehaviors[docsIndex];
    const api = config.CacheBehaviors[apiIndex];
    assert.equal(docs.TargetOriginId, api.TargetOriginId);
    assert.notEqual(docs.TargetOriginId, config.DefaultCacheBehavior.TargetOriginId);
    assert.equal(docs.CachePolicyId, api.CachePolicyId);
    assert.equal(docs.OriginRequestPolicyId, api.OriginRequestPolicyId);
    assert.deepEqual(docs.ResponseHeadersPolicyId, api.ResponseHeadersPolicyId);
    assert.equal(docs.ViewerProtocolPolicy, 'redirect-to-https');
    assert.deepEqual(docs.AllowedMethods, ['GET', 'HEAD', 'OPTIONS']);
  });

  it('permite incrustar solo los PDF públicos y únicamente desde el mismo origen', () => {
    const template = synth();
    const [pdfPolicy] = Object.keys(
      template.findResources('AWS::CloudFront::ResponseHeadersPolicy', {
        Properties: {
          ResponseHeadersPolicyConfig: {
            SecurityHeadersConfig: {
              FrameOptions: { FrameOption: 'SAMEORIGIN', Override: true },
              ContentSecurityPolicy: { ContentSecurityPolicy: "frame-ancestors 'self'", Override: true },
            },
          },
        },
      }),
    );
    const [defaultPolicy] = Object.keys(
      template.findResources('AWS::CloudFront::ResponseHeadersPolicy', {
        Properties: {
          ResponseHeadersPolicyConfig: {
            SecurityHeadersConfig: { FrameOptions: { FrameOption: 'DENY', Override: true } },
          },
        },
      }),
    );
    assert(pdfPolicy);
    assert(defaultPolicy);
    const [distribution] = Object.values(template.findResources('AWS::CloudFront::Distribution'));
    assert(distribution);
    const config = distribution.Properties.DistributionConfig;
    const pdfIndex = config.CacheBehaviors.findIndex(
      (behavior: { PathPattern: string }) => behavior.PathPattern === '/docs/*.pdf',
    );
    const docsIndex = config.CacheBehaviors.findIndex(
      (behavior: { PathPattern: string }) => behavior.PathPattern === '/docs/*',
    );
    assert(pdfIndex >= 0 && docsIndex > pdfIndex);
    assert.deepEqual(config.CacheBehaviors[pdfIndex].ResponseHeadersPolicyId, { Ref: pdfPolicy });
    assert.deepEqual(config.DefaultCacheBehavior.ResponseHeadersPolicyId, { Ref: defaultPolicy });
    for (const [index, behavior] of config.CacheBehaviors.entries()) {
      if (index !== pdfIndex) assert.deepEqual(behavior.ResponseHeadersPolicyId, { Ref: defaultPolicy });
    }
  });

  it('exige certificado de us-east-1 cuando se prepara un dominio propio', () => {
    const app = new App();
    assert.throws(
      () =>
        new WebStack(app, 'InvalidCertificate', {
          environmentName: 'demo',
          frontendAssetPath: assets,
          domainName: 'admision.example.edu.pe',
          certificateArn: 'arn:aws:acm:us-east-2:123456789012:certificate/test',
          apiOriginDomainName: 'abc123.execute-api.us-east-2.amazonaws.com',
        }),
      /us-east-1/,
    );
  });
});
