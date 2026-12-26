#!/bin/sh
# Makes the private certificate authority (CA) and the server's certificate for Rootbook.
#
#   ./make-certs.sh [folder]        default: ~/rootbook-ca
#
# Run it on your own computer, not on the server. The CA can only vouch for rootbook.home.arpa.
# Run it again to renew the server's certificate: an existing CA is reused, never replaced.
set -eu
umask 077

NAME=rootbook.home.arpa
DIR=${1:-"$HOME/rootbook-ca"}
CA_DAYS=3650
SERVER_DAYS=397

mkdir -p "$DIR/server"
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT

# RB_CA_PASS is for the automated test; otherwise openssl asks.
if [ -n "${RB_CA_PASS:-}" ]; then pass_in='-passin env:RB_CA_PASS'; pass_out='-pass env:RB_CA_PASS'; else pass_in=; pass_out=; fi

if [ -e "$DIR/ca.key" ] || [ -e "$DIR/rootbook-ca.crt" ]; then
  if [ ! -e "$DIR/ca.key" ] || [ ! -e "$DIR/rootbook-ca.crt" ]; then
    echo "Only one of ca.key and rootbook-ca.crt is in $DIR. Put the other one back first." >&2
    exit 1
  fi
  echo "Using the CA already in $DIR."
else
  cat > "$work/ca.cnf" <<EOF
[req]
prompt = no
distinguished_name = dn
x509_extensions = ext
[dn]
CN = Rootbook home CA
[ext]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, @names
[names]
permitted;DNS.0 = $NAME
excluded;IP.0 = 0.0.0.0/0.0.0.0
excluded;IP.1 = 0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0
EOF
  echo "Choose a passphrase for the CA key. You need it to renew the certificate."
  # shellcheck disable=SC2086
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -aes-256-cbc $pass_out -out "$work/ca.key"
  echo "The same passphrase again, to sign:"
  # shellcheck disable=SC2086
  openssl req -x509 -new -sha256 -days "$CA_DAYS" -config "$work/ca.cnf" -key "$work/ca.key" $pass_in -out "$work/ca.crt"
  mv "$work/ca.key" "$DIR/ca.key"
  mv "$work/ca.crt" "$DIR/rootbook-ca.crt"
fi

cat > "$work/server.ext" <<EOF
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = DNS:$NAME
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
EOF
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$work/server.key"
openssl req -new -sha256 -subj "/CN=$NAME" -key "$work/server.key" -out "$work/server.csr"
# shellcheck disable=SC2086
openssl x509 -req -sha256 -days "$SERVER_DAYS" -in "$work/server.csr" -extfile "$work/server.ext" \
  -set_serial "0x$(openssl rand -hex 16)" \
  -CA "$DIR/rootbook-ca.crt" -CAkey "$DIR/ca.key" $pass_in -out "$work/server.crt"
openssl verify -CAfile "$DIR/rootbook-ca.crt" -verify_hostname "$NAME" "$work/server.crt" >/dev/null
mv "$work/server.key" "$work/server.crt" "$DIR/server/"

echo
echo "On every device, install:  $DIR/rootbook-ca.crt"
echo "On the server, copy only:  $DIR/server/"
echo "Keep off the server:       $DIR/ca.key"
echo
echo "Fingerprint of the CA, to compare on each device:"
openssl x509 -in "$DIR/rootbook-ca.crt" -noout -fingerprint -sha256
