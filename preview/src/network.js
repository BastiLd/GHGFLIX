/** Nachbau von expo-network: ?mobil=1 tut so, als wäre das Handy im Mobilfunknetz. */
const mobil = new URLSearchParams(location.search).get("mobil") === "1";
export const getIpAddressAsync = async () => "0.0.0.0";
export const getNetworkStateAsync = async () => ({ type: mobil ? "CELLULAR" : "WIFI", isConnected: true, isInternetReachable: true });
export const addNetworkStateListener = () => ({ remove() {} });
