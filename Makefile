.PHONY: setup db web build test integration run

setup:
	npm ci --prefix web
	docker compose pull db
	docker build -t better-prep-runner:dev runner

db:
	docker compose up --wait -d db

web:
	npm --prefix web run build

build: web
	cd backend && ./gradlew bootJar

test: web
	npm --prefix web test
	python3 tests/fixtures.py
	cd backend && ./gradlew check bootJar
	python3 tests/package.py

integration: export RUN_LOCAL_COMPILERS = true
integration: test
	bash tests/integration.sh

run: db build
	java -jar backend/build/libs/roundstride.jar
