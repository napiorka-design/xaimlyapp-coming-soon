# xaimly.app coming-soon waitlist

This HTTP function validates and stores coming-soon signups in the
`comingSoonWaitlist` Firestore collection in `taskpossible-1fef9`.

Deploy from the repository root:

```sh
gcloud functions deploy joinComingSoonWaitlist \
  --gen2 \
  --project=taskpossible-1fef9 \
  --region=europe-west1 \
  --runtime=nodejs22 \
  --source=backend/waitlist \
  --entry-point=joinComingSoonWaitlist \
  --trigger-http \
  --allow-unauthenticated \
  --memory=256Mi \
  --timeout=10s \
  --max-instances=2
```

The endpoint accepts `POST` requests from `https://xaimly.app` and
`https://www.xaimly.app`. It intentionally does not expose any read endpoint.
