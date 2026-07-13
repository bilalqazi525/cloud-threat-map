# Deploying to AWS — step by step

You'll end up with: a Lambda Function URL serving the live CISA feed, and a
CloudFront distribution serving the static site from a private S3 bucket.
No servers to patch or manage.

## Prerequisites

```bash
# Check what you already have
aws --version
terraform --version
node --version   # need 18+
git --version
```

If any are missing:
- AWS CLI: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html
- Terraform: https://developer.hashicorp.com/terraform/install
- Node 18+: https://nodejs.org

Then connect the CLI to your AWS account:

```bash
aws configure
# enter your Access Key ID, Secret Access Key, default region (e.g. us-east-1), output format (json)
```

If you don't have an access key yet: AWS Console → your account name (top
right) → Security credentials → Access keys → Create access key.

## Step 1 — Get the code onto your machine and into GitHub

```bash
# unzip the project I gave you, then:
cd cloud-threat-map
git init
git add .
git commit -m "Initial commit: cloud threat map"

# create a new repo on GitHub first (via github.com, no README/gitignore),
# then:
git remote add origin https://github.com/<your-username>/cloud-threat-map.git
git branch -M main
git push -u origin main
```

## Step 2 — Deploy the live feed as a Lambda function

```bash
cd backend/lambda
zip function.zip feed-handler.js

aws lambda create-function \
  --function-name cloud-threat-map-feed \
  --runtime nodejs20.x \
  --handler feed-handler.handler \
  --zip-file fileb://function.zip \
  --role <EXECUTION_ROLE_ARN> \
  --timeout 10
```

**You need an execution role first** if you don't already have one:

```bash
aws iam create-role \
  --role-name lambda-basic-execution \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'

aws iam attach-role-policy \
  --role-name lambda-basic-execution \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

# copy the Role ARN from the output — that's your <EXECUTION_ROLE_ARN> above
# (IAM roles can take ~10 seconds to propagate before Lambda will accept them)
```

Now give the function a public URL and enable CORS so the browser can call it:

```bash
aws lambda create-function-url-config \
  --function-name cloud-threat-map-feed \
  --auth-type NONE \
  --cors '{"AllowOrigins":["*"],"AllowMethods":["GET"]}'

# grant public invoke permission (required alongside the URL config)
aws lambda add-permission \
  --function-name cloud-threat-map-feed \
  --statement-id FunctionURLAllowPublicAccess \
  --action lambda:InvokeFunctionUrl \
  --principal "*" \
  --function-url-auth-type NONE
```

The `create-function-url-config` output includes a `FunctionUrl` — copy it.
Test it:

```bash
curl https://<your-function-id>.lambda-url.<region>.on.aws/
# should return JSON with cloud-relevant CVE entries
```

**Tighten CORS later**: `"AllowOrigins":["*"]` is fine to get started, but
once you have your CloudFront domain, re-run `create-function-url-config`
(as `update-function-url-config`) with `"AllowOrigins":["https://<your-cloudfront-domain>"]`
so only your site can call it.

## Step 3 — Point the frontend at your Lambda URL

Edit `frontend/config.js`:

```js
window.FEED_URL = "https://<your-function-id>.lambda-url.<region>.on.aws/";
```

Commit that change:

```bash
git add frontend/config.js
git commit -m "Point frontend at deployed Lambda feed URL"
git push
```

## Step 4 — Deploy the static site (S3 + CloudFront) with Terraform

```bash
cd ../../terraform   # back to project root, then into terraform/
terraform init
terraform apply -var="bucket_name=cloud-threat-map-<something-unique-to-you>"
# type "yes" when prompted
```

This takes a few minutes (CloudFront distributions are slow to provision).
When it finishes, note the `cloudfront_domain` output.

## Step 5 — Upload the site files

```bash
aws s3 sync ../frontend s3://cloud-threat-map-<your-bucket-name> --delete
```

## Step 6 — Visit it

```
https://<cloudfront_domain from terraform output>
```

Give it a minute if it 403s immediately — CloudFront is still propagating.

## Updating the site later

Any time you change frontend files:

```bash
aws s3 sync frontend s3://cloud-threat-map-<your-bucket-name> --delete
aws cloudfront create-invalidation --distribution-id <your-distribution-id> --paths "/*"
```

(Get `<your-distribution-id>` with `aws cloudfront list-distributions`.)

## Optional — custom domain

If you own a domain (or want to buy one via Route 53):
1. Request a certificate in ACM, **in us-east-1 regardless of your site's region** (CloudFront requires this): `aws acm request-certificate --domain-name yourdomain.com --validation-method DNS`
2. Add the validation CNAME record ACM gives you to your DNS.
3. Once validated, add the certificate ARN and your domain to the CloudFront distribution (`aliases` + `viewer_certificate` block in `terraform/main.tf`) and re-apply.
4. Point your domain's DNS at the CloudFront distribution (an ALIAS/CNAME record).

## Cost expectations

This is cheap to run: S3 storage for a few static files, CloudFront's free
tier covers most portfolio-level traffic, and Lambda's free tier (1M
requests/month) comfortably covers a feed that refreshes every 15 minutes.
Realistically low single-digit dollars a month even outside free tier, but
set a AWS Budgets alert if you want peace of mind:

```bash
aws budgets create-budget --account-id $(aws sts get-caller-identity --query Account --output text) \
  --budget '{"BudgetName":"cloud-threat-map","BudgetLimit":{"Amount":"5","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}'
```
