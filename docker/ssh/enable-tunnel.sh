#!/bin/bash
# Enables TCP forwarding for the SSH tunnel tests (disabled by default in linuxserver/openssh-server).
# Runs from /custom-cont-init.d before sshd starts: the same edit as the linuxserver mod
# openssh-server-ssh-tunnel, without downloading it at every start (the download fails at times on CI).

if [[ -f /config/sshd/sshd_config ]]; then
  CONFIG_FILE_PATH="/config/sshd/sshd_config"
else
  CONFIG_FILE_PATH="/etc/ssh/sshd_config"
fi

sed -i '/^AllowTcpForwarding/c\AllowTcpForwarding yes' "${CONFIG_FILE_PATH}"
sed -i '/^GatewayPorts/c\GatewayPorts clientspecified' "${CONFIG_FILE_PATH}"
grep -q '^AllowTcpForwarding yes' "${CONFIG_FILE_PATH}" || echo 'AllowTcpForwarding yes' >> "${CONFIG_FILE_PATH}"
echo "TCP forwarding enabled"
