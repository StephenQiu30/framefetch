#!/bin/sh
set -euC
umask 077
printf 'POSTGRES_PASSWORD=%s\nMINIO_ROOT_PASSWORD=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" > .env
