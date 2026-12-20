#!/usr/bin/env bash
# Quick security + versioning checks against a running instance.
# usage: ADMIN_PASSWORD=... bash scripts/smoke.sh [http://localhost:8080]
set -u
BASE=${1:-http://localhost:8080}
PW=${ADMIN_PASSWORD:?set ADMIN_PASSWORD}
JAR=$(mktemp); fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (expected $3, got $2)"; fail=1; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

check "API without login is rejected"        "$(code $BASE/api/diagrams)" 401
check "POST without X-Studio header rejected" "$(code -X POST $BASE/api/auth/login -H 'Content-Type: application/json' -d '{}')" 400
check "wrong password rejected"              "$(code -X POST $BASE/api/auth/login -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"username":"admin","password":"wrong-password"}')" 401
check "login ok"                             "$(code -c $JAR -X POST $BASE/api/auth/login -H 'X-Studio: 1' -H 'Content-Type: application/json' -d "{\"username\":\"admin\",\"password\":\"$PW\"}")" 200

ID=$(curl -s -b $JAR -X POST $BASE/api/diagrams -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"title":"smoke test","system":"smoke"}' | sed -E 's/.*"id":"([^"]+)".*/\1/')
check "diagram created (v1)"                 "$(code -b $JAR $BASE/api/diagrams/$ID/versions/1)" 200
check "stale save is rejected (409)"         "$(code -b $JAR -X POST $BASE/api/diagrams/$ID/versions -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"xml":"x","message":"m","baseVersion":99}')" 409
check "invalid XML is rejected"              "$(code -b $JAR -X POST $BASE/api/diagrams/$ID/versions -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"xml":"<not-bpmn/>","message":"m","baseVersion":1}')" 400
check "API without a key is refused"          "$(code $BASE/api/v1/workflows)" 401
APIRES=$(curl -s -b $JAR -X POST $BASE/api/apikeys -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"name":"smoke"}')
APIKEY=$(echo "$APIRES" | sed -E 's/.*"key":"([^"]+)".*/\1/'); KEYID=$(echo "$APIRES" | sed -E 's/.*"id":([0-9]+).*/\1/')
check "API with a wrong key is refused"       "$(code -H 'X-Api-Key: bpmk_wrongwrongwrongwrongwrong' $BASE/api/v1/workflows)" 401
check "API with the key lists workflows"      "$(code -H "X-Api-Key: $APIKEY" $BASE/api/v1/workflows)" 200
check "API: start lists the start event"      "$(curl -s -H "X-Api-Key: $APIKEY" $BASE/api/v1/workflows/$ID/versions/latest/start | grep -c StartEvent_1)" 1
check "API: unknown step is 404"              "$(code -H "X-Api-Key: $APIKEY" $BASE/api/v1/workflows/$ID/versions/latest/steps/NOPE/next)" 404
check "API: a key cannot call admin routes"   "$(code -H "X-Api-Key: $APIKEY" $BASE/api/apikeys)" 401
check "API: poster link is created"           "$(code -H "X-Api-Key: $APIKEY" -X POST $BASE/api/v1/workflows/$ID/versions/latest/poster-link)" 200
check "API key can be revoked"                "$(code -b $JAR -X POST $BASE/api/apikeys/$KEYID/revoke -H 'X-Studio: 1')" 200
check "a revoked key stops working at once"   "$(code -H "X-Api-Key: $APIKEY" $BASE/api/v1/workflows)" 401
check "delete of a non-archived diagram is refused (409)" "$(code -b $JAR -X DELETE $BASE/api/diagrams/$ID -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"confirmTitle":"smoke test"}')" 409
check "archive works"                        "$(code -b $JAR -X POST $BASE/api/diagrams/$ID/archive -H 'X-Studio: 1')" 200
check "wrong confirmation name is refused"   "$(code -b $JAR -X DELETE $BASE/api/diagrams/$ID -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"confirmTitle":"nope"}')" 400
check "permanent delete (trigger path)"      "$(code -b $JAR -X DELETE $BASE/api/diagrams/$ID -H 'X-Studio: 1' -H 'Content-Type: application/json' -d '{"confirmTitle":"smoke test"}')" 200
check "deleted diagram is gone (404)"        "$(code -b $JAR $BASE/api/diagrams/$ID)" 404
check "bogus public token is 404"            "$(code $BASE/api/public/not-a-real-token)" 404
check "security headers present"             "$(curl -sI $BASE/ | grep -ci 'content-security-policy')" 1
exit $fail
