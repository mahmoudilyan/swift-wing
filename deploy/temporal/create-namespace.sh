#!/bin/sh
set -eu

if temporal operator namespace describe --namespace default >/dev/null 2>&1; then
  echo 'The namespace exists'
else
  temporal operator namespace create --namespace default --retention 7d
fi
