# Appwrite Sites deployment — Footyedge

This repository is a Next.js App Router application. The intended hosting target is **Appwrite Sites with server-side rendering**, connected directly to this GitHub repository. GitHub remains the source of truth; Appwrite builds and serves the application.

Official references:
- [Deploy a Next.js app to Appwrite Sites](https://appwrite.io/docs/products/sites/quick-start/nextjs)
- [Deploy from Git](https://appwrite.io/docs/products/sites/deploy-from-git)
- [Appwrite Sites environment variables](https://appwrite.io/docs/products/sites/environment-variables)

## 1. Create the Site

In the Appwrite Console, open the project that owns the Footyedge TablesDB resources:

1. Open **Sites** and choose **Create site**.
2. Choose **Connect a repository** and authorize GitHub if prompted.
3. Select `as7390028-ux/Footyedge`.
4. Set the production branch to `main` and the root directory to `./`.
5. Select **Next.js** and **SSR** if the Console asks for a rendering mode.
6. Use these build settings.

| Setting | Value |
|---|---|
| Install command | `npm install` |
| Build command | `npm run build` |
| Output directory | `./.next` |
| Production branch | `main` |
| Root directory | `./` |

Do not set Next.js `output: "export"`; the application requires server-side route handlers and runtime environment variables.

## 2. Configure environment variables

Use the variable names in `.env.example`. Add values from the correct Appwrite project and PitchAPI account in the Site's **Environment variables** settings. Mark credentials and API keys as secrets.

Configuration names used by this repository:

- `NEXT_PUBLIC_APPWRITE_ENDPOINT`
- `NEXT_PUBLIC_APPWRITE_PROJECT_ID`
- `APPWRITE_API_KEY` (server-only; never prefix with `NEXT_PUBLIC_`)
- `APPWRITE_DATABASE_ID`
- All configured `APPWRITE_TABLE_*` identifiers from `.env.example`
- `FOOTBALL_LAB_ACCESS_MODE`
- `PITCHAPI_BASE_URL`
- `PITCHAPI_API_KEY` (server-only)

Keep the existing project/database/table identifiers consistent with the already provisioned resources. Do not create a new database or change the Shots table ID as part of hosting setup. Never commit secret values.

The current example sets `FOOTBALL_LAB_ACCESS_MODE=closed`. Keep access closed until sign-in, invited-member authorization and every protected API have been verified in the deployed environment. Do not open the site publicly just to make the homepage load.

After adding or changing variables, trigger a fresh deployment; Appwrite applies changed variables on a subsequent deployment. Review Appwrite's reserved `APPWRITE_*` environment variable names when configuring the server API key.

## 3. Connect the Appwrite Web platform

In Appwrite project settings, ensure the deployed Site hostname is registered as a Web platform (alongside localhost for local development) so browser SDK requests pass platform-origin checks.

## 4. Deploy and verify

1. Start the first deployment from the Appwrite Sites Console.
2. Wait for the deployment build to finish successfully.
3. Open the generated Site URL from the Console; do not guess the hostname.
4. Verify the sign-in page, access-denied behavior, authenticated dashboard and protected API responses.
5. Verify missing credentials fail closed and no API key appears in browser source or network responses.
6. Verify dashboard data availability and ensure the data-quality panel reports source freshness honestly.
7. Only after these checks pass should the generated Site URL replace the old repository homepage value.

## 5. Automatic deployments

With the repository connected and **Deploy on push** enabled, Appwrite Sites automatically creates and activates a deployment for commits pushed to the configured production branch (`main`). GitHub Actions remains the CI validation pipeline; Appwrite Sites provides the actual Next.js hosting runtime.

## Important limitations

Creating the Site, granting Appwrite GitHub repository access, entering secrets and verifying the deployed URL require the project owner to use the Appwrite Console. A green GitHub Actions run is not a production deployment and must not be described as one.
