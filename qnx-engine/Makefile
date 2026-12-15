# TimeVault RT Native QNX 8.0 Engine Makefile
# Supports QNX SDP 8.0 (qcc) as primary target compiler.
# Configurable architecture: QNX_ARCH=x86_64 (default) or aarch64le

QNX_ARCH ?= x86_64
BUILD_DIR := build
BIN_DIR := bin
TARGET := $(BIN_DIR)/timevault-agent

CC_HOST ?= cc
ifeq ($(QNX_ARCH),aarch64le)
  QCC_VARIANT := gcc_ntoaarch64le
else
  QCC_VARIANT := gcc_ntox86_64
endif

ifdef QNX_TARGET
  CC := qcc -V$(QCC_VARIANT)
  IS_QNX := 1
else
  CC := $(CC_HOST)
  IS_QNX := 0
endif

CFLAGS := -std=c11 -O2 -Wall -Wextra -Wpedantic -D_POSIX_C_SOURCE=200809L -Iinclude
LDFLAGS := -lpthread

SRCS := \
	src/main.c \
	src/recorder.c \
	src/circular_buffer.c \
	src/timing.c \
	src/task_manager.c \
	src/deadline_monitor.c \
	src/fault_injector.c \
	src/transport.c \
	src/protocol.c

OBJS := $(patsubst src/%.c,$(BUILD_DIR)/%.o,$(SRCS))

CORE_TEST_OBJS := \
	$(BUILD_DIR)/circular_buffer.o \
	$(BUILD_DIR)/timing.o \
	$(BUILD_DIR)/recorder.o \
	$(BUILD_DIR)/deadline_monitor.o \
	$(BUILD_DIR)/protocol.o

.PHONY: all qnx check-qnx-env dirs test clean

all: check-qnx-env dirs $(TARGET)

qnx: all

check-qnx-env:
ifeq ($(IS_QNX),0)
	$(error QNX_TARGET is not set. Source QNX SDP 8.0 environment first (e.g. qnxsdp-env.sh) before building timevault-agent with qcc. Use 'make test CC_HOST=gcc' only if running portable C unit tests on a POSIX host)
endif

dirs:
	mkdir -p $(BUILD_DIR) $(BIN_DIR)

$(BUILD_DIR)/%.o: src/%.c
	$(CC) $(CFLAGS) -c $< -o $@

$(TARGET): $(OBJS)
	$(CC) $(OBJS) $(LDFLAGS) -o $@

test: dirs $(OBJS)
	$(CC) $(CFLAGS) tests/test_circular_buffer.c $(BUILD_DIR)/circular_buffer.o $(BUILD_DIR)/timing.o $(BUILD_DIR)/recorder.o $(LDFLAGS) -o $(BIN_DIR)/test_circular_buffer
	$(CC) $(CFLAGS) tests/test_timing.c $(BUILD_DIR)/timing.o $(LDFLAGS) -o $(BIN_DIR)/test_timing
	$(CC) $(CFLAGS) tests/test_deadline_monitor.c $(CORE_TEST_OBJS) $(LDFLAGS) -o $(BIN_DIR)/test_deadline_monitor
	$(CC) $(CFLAGS) tests/test_protocol.c $(CORE_TEST_OBJS) $(LDFLAGS) -o $(BIN_DIR)/test_protocol
	$(CC) $(CFLAGS) tests/test_lifecycle.c $(BUILD_DIR)/circular_buffer.o $(BUILD_DIR)/timing.o $(BUILD_DIR)/recorder.o $(BUILD_DIR)/deadline_monitor.o $(BUILD_DIR)/task_manager.o $(BUILD_DIR)/fault_injector.o $(BUILD_DIR)/transport.o $(BUILD_DIR)/protocol.o $(LDFLAGS) -o $(BIN_DIR)/test_lifecycle
	./$(BIN_DIR)/test_circular_buffer
	./$(BIN_DIR)/test_timing
	./$(BIN_DIR)/test_deadline_monitor
	./$(BIN_DIR)/test_protocol
	./$(BIN_DIR)/test_lifecycle

clean:
	rm -rf $(BUILD_DIR) $(BIN_DIR)
